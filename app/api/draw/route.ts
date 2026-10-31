import { NextResponse } from "next/server";
import { BINGO_NUMBERS } from "@/lib/bingo";
import { drawNumber } from "@/lib/draw";
import db from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const draws = (
    db.prepare("SELECT number FROM draws ORDER BY id ASC").all() as {
      number: number;
    }[]
  ).map(({ number }) => number);

  return NextResponse.json({
    draws,
    remaining: BINGO_NUMBERS.length - draws.length,
  });
}

export async function POST() {
  const result = db.transaction(() => {
    const called = new Set(
      (
        db.prepare("SELECT number FROM draws").all() as {
          number: number;
        }[]
      ).map(({ number }) => number),
    );
    const remaining = BINGO_NUMBERS.filter((value) => !called.has(value));
    const next = drawNumber(remaining);

    if (next !== null) db.prepare("INSERT INTO draws (number) VALUES (?)").run(next);
    return {
      number: next,
      remaining: BINGO_NUMBERS.length - called.size - (next === null ? 0 : 1),
    };
  })();

  if (result.number === null) {
    return NextResponse.json({ error: "All 75 numbers have been drawn." }, { status: 409 });
  }

  return NextResponse.json(result);
}

export async function DELETE() {
  db.prepare("DELETE FROM draws").run();
  return NextResponse.json({ ok: true });
}
