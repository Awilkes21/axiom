"use client";

import { useState } from "react";
import { Check, ArrowRight } from "lucide-react";
import Link from "next/link";
import { usePublicDemo, usePublicSession } from "./layout/public-shell";

const steps = [
  [
    "Check availability",
    "Players set weekly hours and exceptions. See when the same lineup can play the entire block.",
  ],
  [
    "Find an opponent",
    "Filter openings by server, level and format. Apply for a slot or propose a different time.",
  ],
  [
    "Confirm practice",
    "Once both teams agree, the scrim appears on each calendar in local time. Send reminders to Discord or invite the same team back next week.",
  ],
];

const players = ["Avery", "Mika", "Jules", "Ren", "Kai"];
const coverage = ["11110", "01111", "01110", "11111", "01101"];
function Availability() {
  return (
    <>
      <table>
        <caption>Thursday · Daybreak</caption>
        <thead>
          <tr>
            <th>Lineup</th>
            {[6, 7, 8, 9, 10].map((hour) => (
              <th key={hour}>{hour} PM</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {players.map((name, i) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {Array.from(coverage[i], (v, h) => (
                <td key={h} className={v === "0" ? "away" : h === 1 || h === 2 ? "best" : "free"}>
                  <span className="sr-only">{v === "0" ? "Unavailable" : "Available"}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="preview-note">
        <Check /> All five available from 7 to 9 PM
      </p>
    </>
  );
}

function Openings() {
  return (
    <>
      <h3>Recommended openings</h3>
      {["Northstar", "Breakpoint", "Afterimage"].map((team, i) => (
        <div className="demo-booking" key={team}>
          <div>
            <strong>{team}</strong>
            <small>5 vs 5 · US East</small>
          </div>
          <div>
            <strong>
              {["Thu", "Fri", "Sat"][i]} · {7 + i}:00 PM
            </strong>
            <small>{i === 0 ? "Full lineup" : "Check availability"}</small>
          </div>
        </div>
      ))}
    </>
  );
}

function Booking() {
  return (
    <>
      <h3>Thursday’s schedule</h3>
      <div className="demo-confirmed">
        <span className="mono">7:00 PM – 9:00 PM</span>
        <strong>Daybreak vs Northstar</strong>
        <p>5 vs 5 · US East</p>
      </div>
      <p className="preview-note">
        <Check /> Confirmed by both teams
      </p>
    </>
  );
}

export function PracticePreview() {
  const [active, select] = useState(0);
  const signed = usePublicSession();
  const demoTeam = usePublicDemo();
  return (
    <section className="shell walkthrough" id="how-it-works">
      <div>
        <h2>How it works</h2>
        <div className="walk-steps">
          {steps.map(([label, detail], index) => (
            <div key={label}>
              <button
                type="button"
                onClick={() => select(index)}
                aria-pressed={active === index}
                aria-controls="example"
              >
                <span className="mono">0{index + 1}</span>
                {label}
                <ArrowRight />
              </button>
              {active === index && <p>{detail}</p>}
            </div>
          ))}
        </div>
        <Link className="link" href={demoTeam ? "/dashboard?teamId=" + demoTeam : signed ? "/dashboard" : "/signup"}>
          {demoTeam ? "Try demo" : signed ? "Open schedule" : "Create account"}
          <ArrowRight />
        </Link>
      </div>
      <div id="example" className="practice-example" aria-live="polite">
        <div className="overline">
          Example <span>/</span> {steps[active][0]}
        </div>
        {active === 0 ? <Availability /> : active === 1 ? <Openings /> : <Booking />}
      </div>
    </section>
  );
}
