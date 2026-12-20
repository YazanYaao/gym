"use client";

import { useState, useContext } from "react";
import type { Reservation, SessionClass } from "@/lib/dal/schedule";
import type { Role } from "@/lib/db/schema";
import { Badge, Empty, Icon } from "./shared";
import { Feedback } from "./feedback";
import { format, dateLabel, time } from "./dates";
import { Details } from "./details";

export type Item = SessionClass | Reservation;
type Props = { role: Role };

function Activity({ name }: { name: string }) {
  const icon = /yoga|pilates|stretch|flow/i.test(name)
    ? "flow"
    : /cycle|spin|ride/i.test(name)
      ? "cycle"
      : /cardio|hiit|boxing|burn/i.test(name)
        ? "energy"
        : "strength";
  return (
    <span className={"activity " + icon}>
      <Icon name={icon} />
    </span>
  );
}

export function Rows({ items, role }: Props & { items: Item[] }) {
  const [selected, setSelected] = useState<Item>();
  const setNotice = useContext(Feedback);
  return (
    <>
      <div className="panel results">
        {items.map((item) => {
          const booking = "status" in item;
          const closed = item.cancelled || item.started;
          const left = booking ? 0 : item.capacity - item.occupied;
          const label = booking
            ? closed || item.status === "CANCELLED"
              ? "Details"
              : "Cancel"
            : role === "TRAINER"
              ? "Participants"
              : role === "ADMIN"
                ? "Manage"
                : item.booked
                  ? "Booked"
                  : "Book class";
          return (
            <article key={booking ? item.id : item.classId}>
              <div className="time">
                {time(item.start)}
                <small>
                  {booking
                    ? dateLabel(item.start)
                    : Math.round((+item.end - +item.start) / 60000) + " min"}
                </small>
              </div>
              <div className="subject">
                <Activity name={item.name} />
                <div>
                  <h3>{item.name}</h3>
                  <small>{item.trainer}</small>
                  {booking && item.member && <small>Member · {item.member}</small>}
                </div>
              </div>
              <div className="availability">
                {item.cancelled ? (
                  <Badge>Class cancelled</Badge>
                ) : booking ? (
                  <Badge>
                    {item.status === "CANCELLED" ? "Cancelled" : closed ? "Past" : "Confirmed"}
                  </Badge>
                ) : closed && role !== "TRAINER" ? (
                  <Badge>Started</Badge>
                ) : (
                  <>
                    <span>
                      {role === "TRAINER"
                        ? item.occupied + " of " + item.capacity + " confirmed"
                        : left
                          ? left + " of " + item.capacity + " left"
                          : "Full"}
                    </span>
                    <progress
                      aria-label="Booked seats"
                      className={left <= 2 ? "low" : ""}
                      max={item.capacity}
                      value={item.occupied}
                    />
                  </>
                )}
              </div>
              <button
                className={label === "Book class" ? "primary" : "btn"}
                onClick={() => {
                  setNotice("");
                  setSelected(item);
                }}
              >
                {label === "Booked" && <Icon name="check" />}
                {label}
              </button>
            </article>
          );
        })}
      </div>
      {selected && (
        <Details
          item={selected}
          role={role}
          close={(message) => {
            setSelected(undefined);
            if (message) setNotice(message);
          }}
        />
      )}
    </>
  );
}

export function Schedule({ items, day, ...props }: Props & { items: SessionClass[]; day: string }) {
  const [filter, setFilter] = useState("");
  const [trainer, setTrainer] = useState("");
  const matches = items.filter(
    (item) =>
      (!trainer || item.trainer === trainer) &&
      item.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      <div className="tools">
        <h2>
          {format(new Date(day), { weekday: "long", month: "short", day: "numeric" })}
          <Badge>{matches.length}</Badge>
        </h2>
        <label className="search">
          <Icon name="search" />
          <input
            type="search"
            aria-label="Search classes"
            placeholder="Search classes"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        {props.role !== "TRAINER" && (
          <select
            aria-label="Filter by trainer"
            value={trainer}
            onChange={(e) => setTrainer(e.target.value)}
          >
            <option value="">All trainers</option>
            {Array.from(new Set(items.map((i) => i.trainer))).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
      </div>
      {matches.length ? (
        <Rows items={matches} {...props} />
      ) : (
        <Empty>
          {items.length ? (
            <button
              className="btn"
              onClick={() => {
                setTrainer("");
                setFilter("");
              }}
            >
              Clear filters
            </button>
          ) : (
            <p>Choose another day to see more classes.</p>
          )}
        </Empty>
      )}
    </>
  );
}
