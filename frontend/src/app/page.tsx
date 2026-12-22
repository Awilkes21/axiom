import type { Metadata } from "next";
import Image from "next/image";
import { PublicGames, StartPractice } from "@/components/home-actions";
import { PracticePreview } from "@/components/practice-preview";
import "./games.css";
import "./home.css";

export const metadata: Metadata = {
  title: "Axiom — Esports scrim scheduling",
  description:
    "Find opponents, compare team availability and book scrims across games and time zones with Axiom.",
};

export default function Home() {
  return (
    <>
      <section className="scrim-hero">
        <Image src="/team-practice.jpg" alt="" fill priority unoptimized />
        <div className="shell">
          <p className="overline">Esports scrim scheduling</p>
          <h1>
            Find your
            <br />
            next <span>scrim.</span>
          </h1>
          <p className="hero-deck">
            See when your team can play, find opponents at your level and book practice across
            time zones.
          </p>
          <StartPractice />
        </div>
      </section>
      <section className="shell home-games" id="games">
        <h2>Supported games</h2>
        <PublicGames />
      </section>
      <PracticePreview />
    </>
  );
}
