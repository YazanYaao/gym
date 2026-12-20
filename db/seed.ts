import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { z } from "zod";
import { hashPassword, checkPassword } from "../lib/auth/password.ts";

const folder = join(tmpdir(), "gym-phase4");
const path = join(folder, "access.json");
const random = () => randomBytes(24).toString("base64url");
const people = [
  ["admin", "Nora Mansour", "ADMIN"],
  ["trainer", "Omar Haddad", "TRAINER"],
  ["member", "Lina Faisal", "MEMBER"],
  ["samir", "Samir Al Ali", "MEMBER"],
  ["huda", "Huda Karim", "MEMBER"],
  ["dana", "Dana Nasser", "MEMBER"],
  ["ali", "Ali Saleh", "MEMBER"],
  ["maya", "Maya Saad", "MEMBER"],
  ["ziyad", "Ziyad Hassan", "MEMBER"],
  ["rima", "Rima Khalid", "MEMBER"],
] as const;
const accounts = z.record(
  z.string(),
  z.object({ id: z.uuid(), email: z.email(), password: z.string().min(24) }),
);
async function credentials() {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  try {
    await writeFile(
      path,
      JSON.stringify(
        Object.fromEntries(
          people
            .slice(0, 3)
            .map(([name]) => [
              name,
              { id: randomUUID(), email: name + "@example.org", password: random() },
            ]),
        ),
        null,
        2,
      ),
      { flag: "wx", mode: 0o600 },
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return accounts.parse(JSON.parse(await readFile(path, "utf8")));
}

async function seed() {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.DATABASE_URL !== "postgresql://gym:local_test_only@127.0.0.1:5433/gym_demo"
  )
    throw new Error();
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const {
      rows: [target],
    } = await client.query("select current_database() as db,current_user as actor");
    if (target.db !== "gym_demo" || target.actor !== "gym") throw new Error();
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(41004)");
    const access = await credentials();
    const ids: Record<string, string> = {};
    const plans: Record<string, string> = {};
    for (const [i, [name, full, role]] of people.entries()) {
      const id = i < 3 ? access[name].id : "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
      const email = name + "@example.org";
      const {
        rows: [existing],
      } = await client.query(
        "select id,role,email,password_hash from users where email=$1 or id=$2",
        [email, id],
      );
      if (existing) {
        if (
          existing.id !== id ||
          existing.email !== email ||
          existing.role !== role ||
          (i < 3 && !(await checkPassword(access[name].password, existing.password_hash)))
        )
          throw new Error();
      } else {
        await client.query(
          "insert into users(id,email,full_name,role,password_hash) values($1,$2,$3,$4,$5)",
          [id, email, full, role, await hashPassword(i < 3 ? access[name].password : random())],
        );
      }
      ids[name] = id;
      if (role !== "MEMBER" || name === "maya") continue;
      const status =
        ({ huda: "EXPIRED", dana: "SUSPENDED", ali: "CANCELLED" } as Record<string, string>)[
          name
        ] ?? "ACTIVE";
      const planId = "00000000-0000-4000-8100-" + String(i).padStart(12, "0");
      const {
        rows: [plan],
      } = await client.query(
        "insert into memberships(id,member_id,plan_name,status,start_date,end_date) select $1,$2,$3,$4,d-12,d+$5::int from (select (now() at time zone 'Asia/Riyadh')::date d) t on conflict(id) do nothing returning member_id",
        [planId, id, i % 2 ? "Studio Plus" : "All Access", status, status === "EXPIRED" ? -2 : 17],
      );
      if (
        !plan &&
        !(
          await client.query("select 1 from memberships where id=$1 and member_id=$2", [planId, id])
        ).rowCount
      )
        throw new Error();
      plans[name] = planId;
    }
    for (const [index, [title, minutes, capacity, participants]] of (
      [
        ["Morning Flow", -1450, 12, ["member", "samir"]],
        ["Strength Foundations", 45, 10, ["samir", "rima"]],
        ["Power Cycle", 95, 2, ["samir", "ziyad"]],
        ["Mobility Flow", 160, 12, ["member"]],
        ["Boxing Basics", 1440, 8, ["rima"]],
        ["Core Pilates", 2900, 14, []],
      ] as const
    ).entries()) {
      const classId = "00000000-0000-4000-8200-" + String(index).padStart(12, "0");
      const created = await client.query(
        "insert into gym_classes(id,trainer_id,name,capacity,start_time,end_time) select $1,$2,$3,$4,t,t+interval '45 minutes' from (select date_trunc('minute',now())+$5*interval '1 minute' t) s on conflict(id) do nothing",
        [classId, ids.trainer, title, capacity, minutes],
      );
      if (created.rowCount)
        for (const person of participants)
          await client.query("insert into bookings(member_id,class_id) values($1,$2)", [
            ids[person],
            classId,
          ]);
    }
    for (const [i, name] of ["samir", "member", "rima"].entries()) {
      await client.query(
        "insert into check_ins(id,member_id,membership_id,checked_in_by,checked_in_at) values($1,$2,$3,$4,now()-$5*interval '1 hour') on conflict(id) do nothing",
        [
          "00000000-0000-4000-8300-" + String(i).padStart(12, "0"),
          ids[name],
          plans[name],
          ids.admin,
          i + 1,
        ],
      );
    }
    await client.query("commit");
    console.info("Demo ready. Private credentials at", path);
  } finally {
    await client.end();
  }
}
seed().catch(() => {
  console.error(
    "Demo seed refused or failed. Check local gym_demo, migrations and fixture ownership.",
  );
  process.exitCode = 1;
});
