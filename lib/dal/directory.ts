import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { gateActor } from "@/lib/services/gate";
const filters = z.strictObject({
  q: z.string().trim().max(100).default(""),
  status: z
    .enum(["", "ACTIVE", "SUSPENDED", "EXPIRED", "CANCELLED", "UPCOMING", "NONE"])
    .default(""),
  sort: z.enum(["name", "expiry", "recent"]).default("name"),
  page: z
    .string()
    .regex(/^[1-9]\d{0,5}$/)
    .default("1"),
});
export type DirectoryRow = {
  id: string;
  name: string;
  email: string;
  plan: string | null;
  status: string;
  expiry: string | null;
  remaining: number;
  last: string | null;
};
export async function directory(token: string | undefined, input: unknown) {
  await gateActor(token, "directory.read");
  const { q, status, sort, page } = filters.parse(input);
  const order = {
    name: sql`lower(name)`,
    expiry: sql`expiry asc nulls last`,
    recent: sql`last desc nulls last`,
  }[sort];
  const { rows } = await db.execute<DirectoryRow>(sql`
 with calendar as (select (statement_timestamp() at time zone 'Asia/Riyadh')::date today),
 directory as (
 select u.id,u.full_name as name,u.email,m.plan_name as plan,m.end_date::text as expiry,
 case when m.id is null then 'NONE' when m.status<>'ACTIVE' then m.status::text
 when m.end_date<today then 'EXPIRED' when m.start_date>today then 'UPCOMING' else 'ACTIVE' end status,
 case when m.status='ACTIVE' and today between m.start_date and m.end_date then m.end_date-today+1 else 0 end remaining,
 (select max(checked_in_at) from check_ins where member_id=u.id) as last
 from users u cross join calendar
 left join lateral (select * from memberships where member_id=u.id
 order by case when today between start_date and end_date then
 case status when 'ACTIVE' then 1 when 'SUSPENDED' then 2 else 3 end
 when start_date>today and status='ACTIVE' then 4 else 5 end,
 case when start_date>today and status='ACTIVE' then start_date end asc,end_date desc,id limit 1) m on true
 where u.role='MEMBER' and (strpos(lower(u.full_name),lower(${q}))>0 or strpos(u.email,lower(${q}))>0))
 select * from directory where (${status}='' or status=${status})
 order by ${order},id limit 26 offset ${(Number(page) - 1) * 25}`);
  return { items: rows.slice(0, 25), more: rows.length > 25 };
}
