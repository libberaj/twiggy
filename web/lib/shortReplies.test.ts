import assert from "node:assert/strict";
import test from "node:test";
import { matchDeterministicShortReply } from "./shortReplies";

test("matchDeterministicShortReply responds deterministically to short social turns", () => {
  const greetings = ["hi", "Hello!", "namaste", "Good morning"];
  for (const g of greetings) {
    const en = matchDeterministicShortReply(g, {
      hinglish: false,
      mealSlot: "Lunch",
      userName: "Libbe Raj",
    });
    assert.ok(en && en.includes("Libbe"), `Expected personalized English greeting for "${g}"`);

    const hi = matchDeterministicShortReply(g, {
      hinglish: true,
      mealSlot: "Dinner",
      userName: "Libbe Raj",
    });
    assert.ok(hi && hi.includes("Namaste Libbe"), `Expected Hinglish greeting for "${g}"`);
  }

  assert.ok(matchDeterministicShortReply("thanks!", { userName: "Sam" }));
  assert.ok(matchDeterministicShortReply("help"));
  assert.ok(matchDeterministicShortReply("bye"));
});

test("matchDeterministicShortReply never intercepts confirmations or food queries", () => {
  const protectedInputs = [
    "yes",
    "YES",
    "ok",
    "okay",
    "confirm",
    "haan",
    "kar do",
    "no",
    "cancel",
    "veg",
    "2",
    "order idly",
    "hi please show spicy dosa under 250",
  ];
  for (const text of protectedInputs) {
    assert.equal(
      matchDeterministicShortReply(text, { hinglish: false, userName: "Libbe" }),
      null,
      `Must NOT hijack "${text}"`,
    );
  }
});
