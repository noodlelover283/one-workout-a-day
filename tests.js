// Tests for One Workout a Day. Serve the folder (python serve.py) and open /tests.html in a
// browser: every test is listed as a pass or fail, and the page title shows the total.

const results = [];
const unfinished = []; // tests that need to wait (the screen tests load the whole app)

// At most this many screen tests run at once. Each loads the whole app in its own frame, and starting
// well over a hundred together made the results depend on how busy the browser was.
const MAX_SCREEN_TESTS_AT_ONCE = 8;
let screenTestsRunning = 0;
const screenTestsWaiting = [];

function startScreenTest(run) {
  screenTestsRunning += 1;
  return run().finally(() => {
    screenTestsRunning -= 1;
    const next = screenTestsWaiting.shift();
    if (next) next();
  });
}

// A test body may be async; its line is added now so the list keeps its order. Async bodies (the
// screen tests) wait for a free slot before they start.
function test(name, body) {
  const result = { name, error: null };
  results.push(result);
  if (body.constructor.name === "AsyncFunction") {
    const finished = new Promise((resolve) => {
      const go = () => resolve(startScreenTest(body));
      if (screenTestsRunning < MAX_SCREEN_TESTS_AT_ONCE) go();
      else screenTestsWaiting.push(go);
    });
    unfinished.push(finished.catch((error) => (result.error = error)));
    return;
  }
  try {
    body();
  } catch (error) {
    result.error = error;
  }
}

function assertEqual(actual, expected, message = "") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message} expected ${e} but got ${a}`.trim());
}

const PLURAL_SUFFIX = /\.(zero|one|two|few|many|other)$/;
// Plural forms differ per language, so compare them as one entry ("reps") instead of one per form.
const baseKeys = (strings) => [...new Set(Object.keys(strings).map((key) => key.replace(PLURAL_SUFFIX, "")))];
const placeholders = (text) => (text.match(/\{\w+\}/g) || []).sort();

// ---------- Exercise demonstrations ----------

test("a built-in exercise links straight to its tutorial video", () => {
  assertEqual(Logic.demoUrl("Squat"), "https://www.youtube.com/watch?v=gcNh17Ckjgg");
});

test("every built-in exercise has a video", () => {
  for (const exercise of Object.keys(Logic.DEFAULT_EXERCISES)) {
    if (!Logic.demoUrl(exercise).includes("/watch?v=")) throw new Error(`${exercise} has no video`);
  }
});

test("a custom exercise links to a YouTube search for its name", () => {
  assertEqual(Logic.demoUrl("  Cable   Fly "), "https://www.youtube.com/results?search_query=Cable%20Fly%20proper%20form");
});

test("a custom exercise named like an object property still gets a search", () => {
  assertEqual(Logic.demoUrl("constructor").includes("/results?search_query="), true);
});

test("every built-in exercise has a form tip and a name in every language", () => {
  for (const [code, language] of Object.entries(registeredLanguages)) {
    for (const exercise of Object.keys(Logic.DEFAULT_EXERCISES)) {
      for (const key of [`tip.${exercise}`, `exercise.${exercise}`]) {
        if (!language.strings[key]) throw new Error(`${code} is missing "${key}"`);
      }
    }
  }
});

// ---------- Translations ----------

test("every language has exactly the same texts as English", () => {
  const english = baseKeys(registeredLanguages.en.strings);
  for (const [code, language] of Object.entries(registeredLanguages)) {
    const own = baseKeys(language.strings);
    const missing = english.filter((key) => !own.includes(key));
    const extra = own.filter((key) => !english.includes(key));
    if (missing.length || extra.length) throw new Error(`${code}: missing ${missing}, extra ${extra}`);
  }
});

test("every translation keeps the same {placeholders} as English", () => {
  const english = registeredLanguages.en.strings;
  for (const [code, language] of Object.entries(registeredLanguages)) {
    for (const [key, text] of Object.entries(language.strings)) {
      const source = english[key] !== undefined ? english[key] : english[key.replace(PLURAL_SUFFIX, ".other")];
      if (source === undefined) continue;
      // Some languages write "one rep" in words, so a singular form may leave out {count}.
      if (PLURAL_SUFFIX.test(key) && !key.endsWith(".other") && !text.includes("{count}")) continue;
      assertEqual(placeholders(text), placeholders(source), `${code} "${key}":`);
    }
  }
});

test("every language has a name, a locale and a text direction", () => {
  for (const [code, language] of Object.entries(registeredLanguages)) {
    if (!language.name || !language.locale || !["ltr", "rtl"].includes(language.dir)) throw new Error(code);
  }
});

// ---------- Weight suggestions ----------

const set = (date, weight, reps, exercise = "Bench Press") => ({ exercise, date, weight, reps });

test("suggests a heavier weight once every top set reaches the rep goal", () => {
  const entries = [set("2026-10-01", 135, 8), set("2026-10-01", 135, 9)];
  const suggestion = Logic.suggestNext(entries, "Bench Press", 8, 5);
  assertEqual([suggestion.weight, suggestion.reps, suggestion.increased], [140, 8, true]);
});

test("repeats the weight and aims for one more rep when the goal was missed", () => {
  const entries = [set("2026-10-01", 135, 8), set("2026-10-01", 135, 6)];
  const suggestion = Logic.suggestNext(entries, "Bench Press", 8, 5);
  assertEqual([suggestion.weight, suggestion.reps, suggestion.increased], [135, 7, false]);
});

test("only the heaviest weight decides the suggestion", () => {
  const entries = [set("2026-10-01", 115, 4), set("2026-10-01", 135, 8)];
  assertEqual(Logic.suggestNext(entries, "Bench Press", 8, 5).weight, 140);
});

test("no suggestion for an exercise that was never logged", () => {
  assertEqual(Logic.suggestNext([set("2026-10-01", 135, 8)], "Squat", 8, 10), null);
});

test("a deload is 10% under the last top weight, rounded to the weight jump, at the rep goal", () => {
  const entries = [set("2026-10-01", 135, 8), set("2026-10-01", 135, 7)];
  const deload = Logic.deloadNext(entries, "Bench Press", 8, 5);
  assertEqual([deload.weight, deload.topWeight, deload.reps], [120, 135, 8]);
});

test("a deload never drops below one weight jump", () => {
  assertEqual(Logic.deloadNext([set("2026-10-01", 5, 8)], "Bench Press", 8, 5).weight, 5);
});

test("no deload for an exercise that was never logged", () => {
  assertEqual(Logic.deloadNext([set("2026-10-01", 135, 8)], "Squat", 8, 10), null);
});

test("no second deload once the last session was already lighter than the best", () => {
  const entries = [set("2026-09-01", 135, 8), set("2026-10-01", 120, 8)];
  assertEqual(Logic.deloadNext(entries, "Bench Press", 8, 5), null);
});

// ---------- Plateau check ----------

const muscleOf = (exercise) => Logic.DEFAULT_EXERCISES[exercise];

test("a muscle group with no new weight record for 21 days is stalled", () => {
  const entries = [set("2026-08-01", 100, 8), set("2026-08-10", 110, 8), set("2026-08-20", 110, 8), set("2026-09-05", 105, 8)];
  const [status] = Logic.plateauStatus(entries, muscleOf, "2026-09-20");
  assertEqual([status.group, status.state], ["Chest", "stalled"]);
});

test("a recent weight record means the group is progressing", () => {
  const entries = [set("2026-08-01", 100, 8), set("2026-08-10", 105, 8), set("2026-09-15", 110, 8)];
  assertEqual(Logic.plateauStatus(entries, muscleOf, "2026-09-20")[0].state, "progressing");
});

test("a group trained on fewer than three days is too new to judge", () => {
  const entries = [set("2026-08-01", 100, 8), set("2026-08-10", 100, 8)];
  assertEqual(Logic.plateauStatus(entries, muscleOf, "2026-10-20")[0].state, "new");
});

test("each muscle group can have its own stall time", () => {
  const entries = [set("2026-08-01", 100, 8), set("2026-08-10", 110, 8), set("2026-08-20", 110, 8)];
  const state = (days) => Logic.plateauStatus(entries, muscleOf, "2026-09-05", () => days)[0].state;
  assertEqual([state(14), state(30)], ["stalled", "progressing"]);
});

// ---------- Input checks ----------

test("rejects a blank exercise name, a negative weight and zero reps", () => {
  assertEqual(Logic.validateEntry({ exercise: "  ", weight: 100, reps: 5 }), "error.exerciseName");
  assertEqual(Logic.validateEntry({ exercise: "Squat", weight: -5, reps: 5 }), "error.weight");
  assertEqual(Logic.validateEntry({ exercise: "Squat", weight: 100, reps: 0 }), "error.reps");
  assertEqual(Logic.validateEntry({ exercise: "Squat", weight: 100, reps: 5 }), "");
});

test("accepts a bodyweight set of 0", () => {
  assertEqual(Logic.validateEntry({ exercise: "Pull-Up", weight: 0, reps: 8 }), "");
});

test("rest time must be between 5 and 3600 whole seconds", () => {
  const errors = [4, 5, 3600, 3601, 90.5].map(Logic.validateRestSeconds);
  assertEqual(errors, ["error.restSeconds", "", "", "error.restSeconds", "error.restSeconds"]);
});

test("a routine needs a name and at least one exercise", () => {
  assertEqual(Logic.validateRoutine({ name: "", exercises: ["Squat"] }) !== "", true);
  assertEqual(Logic.validateRoutine({ name: "Legs", exercises: [] }) !== "", true);
  assertEqual(Logic.validateRoutine({ name: "Legs", exercises: ["Squat"] }), "");
});

// ---------- Program ----------

test("a saved program is cleaned up: bad data becomes none, and counts and dates are kept only when valid", () => {
  assertEqual(Logic.sanitizeProgram(null), null);
  assertEqual(Logic.sanitizeProgram({ routineIds: [] }), null);
  assertEqual(Logic.sanitizeProgram({ routineIds: "a" }), null);
  assertEqual(Logic.sanitizeProgram({ routineIds: ["a", 3, "", "b"], completed: 4, lastDate: "2026-11-02" }), { routineIds: ["a", "b"], completed: 4, lastDate: "2026-11-02", deloadEvery: 0 });
  assertEqual(Logic.sanitizeProgram({ routineIds: ["a"], completed: -2, lastDate: "soon" }), { routineIds: ["a"], completed: 0, lastDate: "", deloadEvery: 0 });
  assertEqual(Logic.sanitizeProgram({ routineIds: ["a"], deloadEvery: 4 }).deloadEvery, 4, "a valid deload setting is kept:");
  assertEqual(Logic.sanitizeProgram({ routineIds: ["a"], deloadEvery: 7 }).deloadEvery, 0, "an unknown deload setting becomes never:");
  assertEqual(Logic.sanitizeProgram({ routineIds: ["a"], completed: 1.5 }).completed, 0, "a count that is not a whole number:");
});

test("the program's week, day and next routine follow how many workouts are done, counting only routines that exist", () => {
  const program = { routineIds: ["push", "pull", "legs"], completed: 0, lastDate: "", deloadEvery: 0 };
  const all = ["push", "pull", "legs"];
  assertEqual(Logic.programStatus(program, all), { routineIds: all, completed: 0, week: 1, day: 1, daysPerWeek: 3, nextRoutineId: "push", deloadEvery: 0, deload: false });
  const status = Logic.programStatus({ ...program, completed: 4 }, all);
  assertEqual([status.week, status.day, status.nextRoutineId], [2, 2, "pull"], "after four workouts:");
  assertEqual(Logic.programStatus({ ...program, completed: 3 }, all).week, 2, "three workouts finish week 1:");
  // A deleted routine drops out of the week.
  const without = Logic.programStatus({ ...program, completed: 2 }, ["push", "legs"]);
  assertEqual([without.daysPerWeek, without.week, without.nextRoutineId], [2, 2, "push"], "without Pull:");
  assertEqual(Logic.programStatus(program, ["other"]), null, "none of its routines remain:");
  assertEqual(Logic.programStatus(null, all), null);
  // A routine may appear twice in a week.
  const twice = Logic.programStatus({ routineIds: ["push", "legs", "push"], completed: 2, lastDate: "" }, ["push", "legs"]);
  assertEqual(twice.nextRoutineId, "push", "the repeat counts as its own day:");
});

test("every Nth week of a program is a deload week, and never means never", () => {
  const every4 = { routineIds: ["a", "b", "c"], completed: 0, lastDate: "", deloadEvery: 4 };
  const all = ["a", "b", "c"];
  const deloadOn = (completed) => Logic.programStatus({ ...every4, completed }, all).deload;
  assertEqual([deloadOn(0), deloadOn(8), deloadOn(9), deloadOn(11), deloadOn(12), deloadOn(21), deloadOn(24)], [false, false, true, true, false, true, false], "weeks 1, 3, 4 (first and last day), 5, 8, 9:");
  assertEqual(Logic.programStatus({ ...every4, deloadEvery: 0, completed: 9 }, all).deload, false, "never:");
  assertEqual(Logic.PROGRAM_DELOAD_CHOICES.includes(Logic.DEFAULT_PROGRAM_DELOAD), true);
});

test("suggestions leave out warm-ups, the lighter sets of deload weeks, and anything on or after the day", () => {
  const entries = [
    { id: "1", date: "2026-11-01", exercise: "Squat", weight: 200, reps: 5 },
    { id: "2", date: "2026-11-02", exercise: "Squat", weight: 100, reps: 5, warmup: true },
    { id: "3", date: "2026-11-03", exercise: "Squat", weight: 180, reps: 5, deload: true },
    { id: "4", date: "2026-11-05", exercise: "Squat", weight: 210, reps: 5 },
  ];
  assertEqual(Logic.suggestionHistory(entries, "2026-11-10").map((entry) => entry.id), ["1", "4"], "the history:");
  assertEqual(Logic.suggestionHistory(entries, "2026-11-05").map((entry) => entry.id), ["1"], "nothing on the day itself:");
});

test("a finished workout counts once a day, and a deleted routine is removed from the program", () => {
  const program = { routineIds: ["a", "b"], completed: 0, lastDate: "" };
  const first = Logic.completeProgramWorkout(program, "2026-11-02");
  assertEqual([first.completed, first.lastDate], [1, "2026-11-02"], "first workout:");
  assertEqual(Logic.completeProgramWorkout(first, "2026-11-02"), first, "a second one the same day does not count:");
  assertEqual(Logic.completeProgramWorkout(first, "2026-11-03").completed, 2, "the next day counts:");
  assertEqual(Logic.removeRoutineFromProgram(program, "a").routineIds, ["b"]);
  assertEqual(Logic.removeRoutineFromProgram({ routineIds: ["a"], completed: 3, lastDate: "" }, "a"), null, "nothing left:");
  assertEqual(Logic.validateProgram([]) !== "", true);
  assertEqual(Logic.validateProgram(["a"]), "");
});

test("every starter program uses only built-in exercises, has real targets, and builds routines with fixed ids", () => {
  const names = { push: "Push", pull: "Pull", legs: "Legs" };
  for (const [key, starter] of Object.entries(Logic.STARTER_PROGRAMS)) {
    const { routines, program } = Logic.starterProgram(key, names);
    assertEqual(routines.length, starter.days.length, `${key} routines:`);
    for (const routine of routines) {
      assertEqual(Logic.validateRoutine({ name: routine.name, exercises: routine.exercises }), "", `${key}: ${routine.name} is a valid routine:`);
      for (const exercise of routine.exercises) {
        if (!Logic.DEFAULT_EXERCISES[exercise]) throw new Error(`${key} uses "${exercise}", which is not a built-in exercise`);
        const target = routine.targets[exercise];
        if (!target || !(target.sets >= 1 && target.reps >= 1)) throw new Error(`${key}: ${exercise} needs a target`);
      }
      assertEqual(Logic.sanitizeTargets(routine.targets, routine.exercises), routine.targets, `${key}: the targets are the kind that is saved:`);
    }
    assertEqual(routines.map((routine) => routine.id), starter.days.map((day) => `starter-${key}-${day.key}`), `${key} ids:`);
    assertEqual(program.routineIds, routines.map((routine) => routine.id), `${key} program:`);
    assertEqual([program.completed, program.lastDate], [0, ""], `${key} starts fresh:`);
    assertEqual(Logic.sanitizeProgram(program), program, `${key}: the program is the kind that is saved:`);
  }
});

test("a muscle group is marked low when it was trained before this week but ended last week under the band", () => {
  // counts[7] is this week, which is not over yet; counts[6] is last week.
  const groups = [
    { group: "Legs", counts: [0, 0, 0, 10, 10, 8, 6, 0] },
    { group: "Chest", counts: [0, 0, 0, 0, 12, 12, 12, 2] },
    { group: "Back", counts: [0, 0, 0, 0, 0, 0, 0, 5] },
    { group: "Core", counts: [0, 0, 0, 0, 0, 0, 0, 0] },
    { group: "Arms", counts: [3, 0, 0, 0, 0, 0, 0, 0] },
    { group: "Shoulders", counts: [0, 0, 0, 0, 0, 0, 10, 0] },
    { group: "Other", counts: [0, 0, 0, 0, 0, 0, 9, 0] },
  ];
  assertEqual(
    Logic.lowVolumeGroups(groups),
    [{ group: "Legs", sets: 6 }, { group: "Arms", sets: 0 }, { group: "Other", sets: 9 }],
    "low last week, in order:"
  );
  assertEqual(Logic.lowVolumeGroups([{ group: "Legs", counts: [3] }]), [], "one week of data is nothing to compare:");
  assertEqual(Logic.lowVolumeGroups([]), []);
});

test("with a weekly goal the streak counts weeks that reached it, and the current week does not break it until it ends", () => {
  // Weeks start on Monday (1). Today is Wednesday 14 Oct: this week has 2 workout days, last week 3, the week before 2.
  const days = new Set(["2026-10-12", "2026-10-13", "2026-10-05", "2026-10-06", "2026-10-07", "2026-09-28", "2026-09-29"]);
  const streak = (goal) => Logic.currentWeeklyStreak(days, "2026-10-14", 1, goal);
  assertEqual(streak(1), 3, "any workout:");
  assertEqual(streak(2), 3, "this week has reached 2:");
  assertEqual(streak(3), 1, "this week has not reached 3 yet, which does not break it; last week did, the week before did not:");
  assertEqual(streak(4), 0, "no week reached 4:");
  assertEqual(Logic.currentWeeklyStreak(days, "2026-10-14", 1), streak(1), "no goal means any workout:");
  assertEqual(Logic.currentWeeklyStreak(new Set(["2026-10-20"]), "2026-10-14", 1, 1), 0, "a day after today counts for nothing:");
});

test("the stat strip's streak ignores days with only warm-up sets, and follows the goal", () => {
  const entries = [
    { id: "1", date: "2026-10-12", exercise: "Squat", weight: 45, reps: 10, warmup: true },
    { id: "2", date: "2026-10-13", exercise: "Squat", weight: 200, reps: 5 },
    { id: "3", date: "2026-10-06", exercise: "Squat", weight: 195, reps: 5 },
  ];
  const week = (goal) => Logic.weekAtAGlance(entries, "2026-10-14", 1, goal);
  assertEqual(week(null).workouts, 1, "the warm-up-only day is not a workout:");
  assertEqual(week(null).streak, 2, "this week and last week each had a real workout:");
  assertEqual(week(2).streak, 0, "neither week reached 2 workout days:");
});

test("a weekly goal is a whole number from 1 to 7, and anything else is dropped from saved data", () => {
  for (const good of [1, 4, 7]) assertEqual(Logic.validateWeeklyGoal(good), "", `${good} is fine:`);
  for (const bad of [0, 8, -1, 2.5, NaN]) assertEqual(Logic.validateWeeklyGoal(bad) !== "", true, `${bad} is refused:`);
  assertEqual([3, 8, "3", null, undefined, 2.5].map(Logic.sanitizeWeeklyGoal), [3, null, null, null, null, null], "saved values:");
});

// ---------- Monthly recap ----------

const recapGroups = { Squat: "Legs", "Bench Press": "Chest", "Barbell Row": "Back" };
const recapOptions = (extra = {}) => ({ muscleOf: (exercise) => recapGroups[exercise] || "", weekStart: 1, goal: null, bodyweights: [], today: "2026-11-15", ...extra });
const recapEntries = [
  { id: "1", date: "2026-09-20", exercise: "Squat", weight: 200, reps: 5 },
  { id: "2", date: "2026-09-25", exercise: "Barbell Row", weight: 100, reps: 8 },
  { id: "3", date: "2026-10-05", exercise: "Squat", weight: 220, reps: 5 },
  { id: "4", date: "2026-10-05", exercise: "Squat", weight: 220, reps: 5 },
  { id: "5", date: "2026-10-06", exercise: "Bench Press", weight: 135, reps: 8 },
  { id: "6", date: "2026-10-07", exercise: "Squat", weight: 100, reps: 10, warmup: true },
  { id: "7", date: "2026-10-12", exercise: "Squat", weight: 225, reps: 3 },
  { id: "8", date: "2026-10-13", exercise: "Bench Press", weight: 140, reps: 8 },
  { id: "9", date: "2026-10-13", exercise: "Barbell Row", weight: 105, reps: 8 },
  { id: "10", date: "2026-12-01", exercise: "Squat", weight: 300, reps: 1 },
];

test("the monthly recap counts the month's workouts, sets, weight lifted, new top weights and most-trained group", () => {
  const recap = Logic.monthlyRecap(recapEntries, 2026, 9, recapOptions());
  assertEqual([recap.workouts, recap.workoutsPrevious], [4, 2], "workout days, this month and last:");
  assertEqual(recap.sets, 6, "sets (the warm-up is left out):");
  assertEqual(recap.volumeLb, 5915, "weight lifted:");
  assertEqual(recap.topGroup, { group: "Legs", sets: 3 }, "most trained:");
  // Squat and Barbell Row beat an earlier top weight; Bench Press had no earlier session, so it is not a record.
  assertEqual(recap.records.map((r) => [r.exercise, r.weight, r.previous]), [["Squat", 225, 200], ["Barbell Row", 105, 100]], "new top weights, biggest gain first:");
  assertEqual([recap.improved.exercise, recap.improved.percent], ["Squat", 12.5], "improved most:");
  assertEqual([recap.goalWeeks, recap.bodyweight], [null, null], "no goal and no weigh-ins:");
});

test("the monthly recap counts goal weeks that start in the month, only once they have started, and reads bodyweight", () => {
  const goal2 = Logic.monthlyRecap(recapEntries, 2026, 9, recapOptions({ goal: 2 }));
  // Weeks starting on Mondays 5, 12, 19 and 26 October: the first two had two workout days (the warm-up day does not count).
  assertEqual(goal2.goalWeeks, { done: 2, total: 4 }, "goal weeks in October:");
  const november = [{ id: "n1", date: "2026-11-03", exercise: "Squat", weight: 100, reps: 5 }, { id: "n2", date: "2026-11-20", exercise: "Squat", weight: 100, reps: 5 }];
  const partial = Logic.monthlyRecap(november, 2026, 10, recapOptions({ goal: 1 }));
  assertEqual(partial.goalWeeks, { done: 1, total: 2 }, "Mondays 2 and 9 November have started; the 16th has not:");
  assertEqual(partial.workouts, 1, "a day after today counts for nothing:");
  const weights = [{ date: "2026-10-01", weight: 180 }, { date: "2026-10-28", weight: 178 }, { date: "2026-09-30", weight: 181 }];
  assertEqual(Logic.monthlyRecap(recapEntries, 2026, 9, recapOptions({ bodyweights: weights })).bodyweight, { from: 180, to: 178, count: 2 }, "October's weigh-ins:");
  const empty = Logic.monthlyRecap(recapEntries, 2026, 7, recapOptions());
  assertEqual([empty.workouts, empty.sets, empty.records, empty.topGroup, empty.improved], [0, 0, [], null, null], "a month with nothing:");
});

// ---------- How a set felt ----------

// Three sets of Bench Press in one session, with the given reps and feelings, for the suggestion rules.
function benchSession(sets) {
  return sets.map(([weight, reps, feel], n) => ({ id: `b${n}`, date: "2026-11-01", exercise: "Bench Press", weight, reps, ...(feel ? { feel } : {}) }));
}
const suggestAfter = (sets) => Logic.suggestNext(benchSession(sets), "Bench Press", 8, 5);

test("a hard set at the top weight holds the weight even when the rep goal was reached", () => {
  const plain = suggestAfter([[140, 8], [140, 8], [140, 8]]);
  assertEqual([plain.weight, plain.increased, plain.held, plain.doubled], [145, true, false, false], "unrated:");
  const hard = suggestAfter([[140, 8, "right"], [140, 8, "hard"], [140, 8]]);
  assertEqual([hard.weight, hard.reps, hard.increased, hard.held], [140, 8, false, true], "one hard set holds it:");
  // Rated sets at a lighter weight do not count; only the top weight does.
  assertEqual(suggestAfter([[140, 8, "right"], [135, 8, "hard"]]).weight, 145, "a hard set below the top weight is ignored:");
});

test("sets at the top weight that all felt easy go up two jumps, and anything less than all does not", () => {
  const easy = suggestAfter([[140, 8, "easy"], [140, 8, "easy"], [140, 8, "easy"]]);
  assertEqual([easy.weight, easy.increased, easy.doubled], [150, true, true], "all easy:");
  assertEqual(suggestAfter([[140, 8, "easy"], [140, 8, "easy"], [140, 8, "right"]]).weight, 145, "one just right:");
  assertEqual(suggestAfter([[140, 8, "easy"], [140, 8, "easy"], [140, 8]]).weight, 145, "one unrated:");
});

test("how a set felt changes nothing while the rep goal was missed", () => {
  const missed = (feel) => suggestAfter([[140, 8, feel], [140, 7, feel]]);
  for (const feel of ["easy", "right", "hard", undefined]) {
    const result = missed(feel);
    assertEqual([result.weight, result.reps, result.increased, result.held, result.doubled], [140, 8, false, false, false], `rated ${feel}:`);
  }
});

test("a set's feeling can be set, changed and cleared without touching the original, and a bad saved value is dropped", () => {
  const entries = [{ id: "1", weight: 100, reps: 5 }, { id: "2", weight: 100, reps: 5, feel: "easy" }];
  const rated = Logic.setFeel(entries, "1", "hard");
  assertEqual(rated.map((e) => e.feel), ["hard", "easy"], "set:");
  assertEqual(entries[0].feel, undefined, "the original is untouched:");
  assertEqual(Logic.setFeel(rated, "2", null).map((e) => e.feel), ["hard", undefined], "cleared:");
  assertEqual("feel" in Logic.setFeel(rated, "2", null)[1], false, "cleared means gone:");
  const loaded = Logic.sanitizeEntryFeel([{ id: "a", feel: "bogus" }, { id: "b", feel: 3 }, { id: "c", feel: "right" }, { id: "d" }]);
  assertEqual(loaded.map((e) => e.feel), [undefined, undefined, "right", undefined], "saved values:");
  assertEqual(loaded.some((e) => "feel" in e && e.feel === undefined), false, "bad values are removed, not set to undefined:");
});

// ---------- Plateau history ----------

const plateauGroups = { Squat: "Legs", "Leg Press": "Legs", "Bench Press": "Chest", "Barbell Row": "Back", "Lat Pulldown": "Back" };
const plateauOf = (exercise) => plateauGroups[exercise] || "";
const liftsOn = (exercise, weight, dates) => dates.map((date, n) => ({ id: `${exercise}-${date}-${n}`, date, exercise, weight, reps: 5 }));
const plateauEntries = [
  // Legs: a long plateau at 200, ended by a Squat record on 10-10; then a new exercise on 10-20, then nothing new.
  ...liftsOn("Squat", 200, ["2026-09-01", "2026-09-05", "2026-09-10", "2026-09-15"]),
  ...liftsOn("Squat", 205, ["2026-10-10", "2026-10-12", "2026-10-14", "2026-10-16"]),
  ...liftsOn("Leg Press", 300, ["2026-10-20", "2026-10-25", "2026-10-30", "2026-11-05"]),
  // Chest: only two sessions in a 75-day gap, which is time off and not a plateau, then a record.
  ...liftsOn("Bench Press", 100, ["2026-08-01", "2026-08-05", "2026-08-10"]),
  ...liftsOn("Bench Press", 105, ["2026-10-15"]),
  // Back: a plateau ended by the first session of a new exercise.
  ...liftsOn("Barbell Row", 100, ["2026-08-01", "2026-08-05", "2026-08-10", "2026-08-15"]),
  ...liftsOn("Lat Pulldown", 80, ["2026-09-20"]),
];
const plateauToday = "2026-11-30";

test("plateau history lists each stretch that ran past the limit, newest first, with what ended it", () => {
  const history = Logic.plateauHistory(plateauEntries, plateauOf, plateauToday);
  const legs = history.find((item) => item.group === "Legs").plateaus;
  assertEqual(legs.length, 2, "Legs has two plateaus:");
  assertEqual(legs[0], { start: "2026-10-20", end: null, days: 41, sessions: 3, brokenBy: null }, "the one still going comes first:");
  assertEqual(legs[1], { start: "2026-09-01", end: "2026-10-10", days: 39, sessions: 3, brokenBy: { exercise: "Squat", weight: 205, first: false } }, "the finished one:");
  // 10 days from the Squat record to the Leg Press first session is under the limit, so it is not a plateau.
  assertEqual(history.map((item) => item.group), ["Chest", "Back", "Legs"], "groups in the usual order:");
});

test("time off is not a plateau, and a new exercise's first session can end one", () => {
  const history = Logic.plateauHistory(plateauEntries, plateauOf, plateauToday);
  // Chest: Aug 1 to Oct 15 had only two sessions in between, so only the stretch since the October record counts.
  const chest = history.find((item) => item.group === "Chest").plateaus;
  assertEqual(chest, [{ start: "2026-10-15", end: null, days: 46, sessions: 0, brokenBy: null }], "chest:");
  const back = history.find((item) => item.group === "Back").plateaus;
  const finished = back.find((p) => p.end !== null);
  assertEqual([finished.start, finished.end, finished.days, finished.sessions], ["2026-08-01", "2026-09-20", 50, 3], "back's finished plateau:");
  assertEqual(finished.brokenBy, { exercise: "Lat Pulldown", weight: 80, first: true }, "ended by a new exercise:");
});

test("the plateaus still going are the groups the plateau check calls stalled, and a group's own limit decides", () => {
  const stalledNow = Logic.plateauStatus(plateauEntries, plateauOf, plateauToday).filter((s) => s.state === "stalled").map((s) => s.group).sort();
  const ongoing = Logic.plateauHistory(plateauEntries, plateauOf, plateauToday).filter((item) => item.plateaus.some((p) => p.end === null)).map((item) => item.group).sort();
  assertEqual(ongoing, stalledNow, "history and the check agree on who is stalled:");
  // With a 60-day limit for Legs, neither of its stretches (39 and 41 days) is a plateau.
  const longer = Logic.plateauHistory(plateauEntries, plateauOf, plateauToday, (group) => (group === "Legs" ? 60 : 21));
  assertEqual(longer.some((item) => item.group === "Legs"), false, "Legs with a longer limit:");
  assertEqual(Logic.plateauHistory([], plateauOf, plateauToday), [], "no sets, no history:");
  // Sets dated after today are ignored.
  const future = liftsOn("Squat", 200, ["2026-09-01", "2026-09-05", "2026-09-10", "2026-09-15", "2027-01-01"]);
  assertEqual(Logic.plateauHistory(future, plateauOf, "2026-12-31")[0].plateaus.map((p) => p.end), [null], "a future set cannot end a plateau:");
});

// ---------- Eating on training days vs rest days ----------

// One meal on a day with a single food, where only the numbers given are entered.
const ateOn = (date, { carbs, calories, protein, fat }, id = date) => ({
  id: `meal-${id}`,
  date,
  type: "lunch",
  foods: [{ name: "Food", category: "carb", carbs, ...(calories === undefined ? {} : { calories }), ...(protein === undefined ? {} : { protein }), ...(fat === undefined ? {} : { fat }) }],
});
const workoutOn = (date, warmup = false) => ({ id: `w-${date}`, date, exercise: "Squat", weight: 100, reps: 5, ...(warmup ? { warmup: true } : {}) });

test("eating is averaged separately on training days and rest days, counting only days with meals logged", () => {
  const entries = [workoutOn("2026-11-02"), workoutOn("2026-11-04"), workoutOn("2026-11-09"), workoutOn("2026-11-12"), workoutOn("2026-11-06", true)];
  const meals = [
    ateOn("2026-11-02", { carbs: 300, calories: 3000, protein: 160 }),
    ateOn("2026-11-04", { carbs: 320, calories: 3200, protein: 170 }),
    ateOn("2026-11-09", { carbs: 340, calories: 3400, protein: 180 }),
    ateOn("2026-11-05", { carbs: 200, calories: 2400, protein: 120 }),
    // A warm-up alone does not make a training day.
    ateOn("2026-11-06", { carbs: 180, calories: 2200, protein: 100 }),
    // No protein entered on this one, so it is left out of the protein average only.
    ateOn("2026-11-07", { carbs: 220, calories: 2600 }),
    // Outside the 30 days, and after today: both ignored.
    ateOn("2026-10-15", { carbs: 999, calories: 9999, protein: 999 }),
    ateOn("2026-12-01", { carbs: 999, calories: 9999, protein: 999 }),
  ];
  const result = Logic.eatingByDayKind(entries, meals, "2026-11-30", 30);
  // 11-12 had a workout but no meals, so it is not counted either.
  assertEqual(result.training, { days: 3, carbs: 320, protein: 170, calories: 3200, fat: null }, "training days:");
  assertEqual(result.rest, { days: 3, carbs: 200, protein: 110, calories: 2400, fat: null }, "rest days:");
});

test("with no meals, or nothing entered for a nutrient, the averages are null rather than zero", () => {
  const none = Logic.eatingByDayKind([workoutOn("2026-11-02")], [], "2026-11-30", 30);
  assertEqual(none, { training: { days: 0, carbs: null, protein: null, calories: null, fat: null }, rest: { days: 0, carbs: null, protein: null, calories: null, fat: null } }, "nothing logged:");
  // Only carbs entered: calories and protein stay null, carbs is a real number.
  const carbsOnly = Logic.eatingByDayKind([], [ateOn("2026-11-03", { carbs: 0 }), ateOn("2026-11-04", { carbs: 5 })], "2026-11-30", 30);
  assertEqual([carbsOnly.rest.days, carbsOnly.rest.carbs, carbsOnly.rest.calories, carbsOnly.training.days], [2, 3, null, 0], "carbs only:");
});

// ---------- Food amounts in grams ----------

test("a saved food's numbers scale to another amount, to a tenth (calories to a whole number), and never invent a number", () => {
  const rice = { name: "Rice", category: "carb", carbs: 90, calories: 205, protein: 4, grams: 200 };
  assertEqual(Logic.scaleFood(rice, 300), { carbs: 135, calories: 308, protein: 6, fat: null }, "300 g, 1.5 times:");
  assertEqual(Logic.scaleFood(rice, 50), { carbs: 22.5, calories: 51, protein: 1, fat: null }, "50 g, a quarter:");
  assertEqual(Logic.scaleFood(rice, 200), { carbs: 90, calories: 205, protein: 4, fat: null }, "the same amount:");
  assertEqual(Logic.scaleFood({ ...rice, grams: undefined }, 100), null, "saved without an amount, nothing to scale from:");
  for (const bad of [0, -5, NaN, undefined]) assertEqual(Logic.scaleFood(rice, bad), null, `an amount of ${bad}:`);
  assertEqual(Logic.scaleFood({ name: "Egg", category: "protein", carbs: 0.6, grams: 50 }, 100), { carbs: 1.2, calories: null, protein: null, fat: null }, "only carbs entered:");
});

test("a food's amount must be above 0 and at most 10,000 g, and it is kept when saved, copied and restored", () => {
  const ok = { name: "Rice", carbs: 90 };
  assertEqual(Logic.validateFood({ ...ok, grams: null }), "", "no amount is fine:");
  assertEqual(Logic.validateFood({ ...ok, grams: 200 }), "", "200 g:");
  for (const bad of [0, -1, 10001]) assertEqual(Logic.validateFood({ ...ok, grams: bad }), "error.foodAmount", `${bad} g:`);
  const food = { name: "Rice", category: "carb", carbs: 90, grams: 200 };
  assertEqual(Logic.foodFields(food).grams, 200, "kept:");
  assertEqual("grams" in Logic.foodFields({ ...food, grams: null }), false, "left out when there is none:");
  // Saved data with a bad amount loses the food (library) or the meal; a good one survives.
  assertEqual(Logic.sanitizeFoodLibrary([food, { ...food, name: "Oats", grams: 0 }, { ...food, name: "Fish", grams: "5" }]).map((f) => f.name), ["Rice"], "library:");
  const meal = (grams) => ({ id: "m", date: "2026-11-01", type: "lunch", foods: [{ ...food, ...(grams === undefined ? {} : { grams }) }] });
  assertEqual(Logic.sanitizeMeals([meal(200), meal(-3)]).map((m) => m.foods[0].grams), [200], "meals:");
  assertEqual(Logic.sanitizeMeals([meal(undefined)]).length, 1, "a meal with no amount is fine:");
});

// ---------- Saved data and helpers ----------

test("old '3 sets of 8' entries are split into separate sets", () => {
  const migrated = Logic.migrateEntries([{ id: "a", exercise: "Squat", date: "2026-10-01", weight: 100, reps: 8, sets: 3 }]);
  assertEqual(migrated.map((entry) => entry.id), ["a-1", "a-2", "a-3"]);
  assertEqual(migrated.every((entry) => entry.sets === undefined), true);
});

test("exercise names match regardless of case and extra spaces", () => {
  assertEqual(Logic.findKnownExercise("  bench   PRESS ", {}), "Bench Press");
  assertEqual(Logic.findKnownExercise("Cable Fly", {}), null);
});

test("weights convert between pounds and kilograms", () => {
  assertEqual(Logic.formatWeight(Logic.toLb(60, "kg"), "kg"), "60");
  assertEqual(Logic.formatWeight(135, "lb"), "135");
});

test("the rest clock shows minutes and seconds", () => {
  assertEqual([90, 5, 0, -3, 59.2].map(Logic.formatClock), ["1:30", "0:05", "0:00", "0:00", "1:00"]);
});

test("bad saved display settings fall back to the defaults", () => {
  assertEqual(Logic.sanitizeAppearance({ theme: "neon", textSize: 999 }), Logic.DEFAULT_APPEARANCE);
  assertEqual(Logic.sanitizeAppearance({ theme: "dark", textSize: 150 }), { theme: "dark", textSize: 150 });
});

// ---------- Editing and deleting custom exercises ----------

const customData = () => ({
  entries: [
    { id: "1", ...set("2026-10-01", 30, 10, "Cabel Fly") },
    { id: "2", ...set("2026-10-02", 135, 8, "Bench Press") },
    { id: "3", ...set("2026-10-03", 35, 10, "Cabel Fly") },
  ],
  routines: [
    { id: "r1", name: "Push", exercises: ["Bench Press", "Cabel Fly"] },
    { id: "r2", name: "Legs", exercises: ["Squat"] },
  ],
  customExercises: { "Cabel Fly": "Chest" },
});

test("renaming a custom exercise updates its sets, routines and group, and leaves everything else alone", () => {
  const result = Logic.renameExercise(customData(), "Cabel Fly", "Cable Fly", "Arms");
  assertEqual(result.entries.map((e) => e.exercise), ["Cable Fly", "Bench Press", "Cable Fly"]);
  assertEqual(result.routines.map((r) => r.exercises), [["Bench Press", "Cable Fly"], ["Squat"]]);
  assertEqual(result.customExercises, { "Cable Fly": "Arms" });
  assertEqual([result.newName, result.merging], ["Cable Fly", false]);
});

test("only changing the muscle group keeps the name and every set", () => {
  const result = Logic.renameExercise(customData(), "Cabel Fly", "Cabel Fly", "Shoulders");
  assertEqual(result.customExercises, { "Cabel Fly": "Shoulders" });
  assertEqual(result.entries.length, 3);
});

test("changing only the capital letters is a rename, not a merge", () => {
  const result = Logic.renameExercise(customData(), "Cabel Fly", "cabel fly", "Chest");
  assertEqual([result.merging, result.newName], [false, "cabel fly"]);
});

test("renaming into an existing exercise merges them and keeps that exercise's group", () => {
  const data = { ...customData(), customExercises: { "Cabel Fly": "Chest", "Chest Fly": "Arms" } };
  const result = Logic.renameExercise(data, "Cabel Fly", "chest fly", "Back");
  assertEqual([result.merging, result.newName, result.customExercises], [true, "Chest Fly", { "Chest Fly": "Arms" }]);
  assertEqual(result.entries.map((e) => e.exercise), ["Chest Fly", "Bench Press", "Chest Fly"]);
});

test("merging a typo into a built-in exercise moves its sets there, once per routine", () => {
  const data = customData();
  data.entries[0].exercise = "Bench Pres";
  data.customExercises = { "Bench Pres": "Arms" };
  data.routines = [{ id: "r1", name: "Push", exercises: ["Bench Press", "Bench Pres"] }];
  const result = Logic.renameExercise(data, "Bench Pres", "Bench Press", "Arms");
  assertEqual([result.merging, result.customExercises, result.entries[0].exercise], [true, {}, "Bench Press"]);
  assertEqual(result.routines[0].exercises, ["Bench Press"]);
});

test("deleting a custom exercise removes its sets and its place in routines only", () => {
  const result = Logic.deleteExercise(customData(), "Cabel Fly");
  assertEqual(result.entries.map((e) => e.exercise), ["Bench Press"]);
  assertEqual(result.routines.map((r) => r.exercises), [["Bench Press"], ["Squat"]]);
  assertEqual(result.customExercises, {});
});

test("usage counts the sets and routines an exercise appears in", () => {
  assertEqual(Logic.exerciseUsage(customData(), "Cabel Fly"), { sets: 2, routines: 1 });
  assertEqual(Logic.exerciseUsage(customData(), "Deadlift"), { sets: 0, routines: 0 });
});

// ---------- Routine targets ----------

test("typed targets become numbers, and boxes left empty mean no target", () => {
  const typed = { "Bench Press": { sets: "3", reps: " 8 " }, "Squat": { sets: "", reps: "" }, "Row": undefined };
  assertEqual(Logic.parseTargets(["Bench Press", "Squat", "Row"], typed), { targets: { "Bench Press": { sets: 3, reps: 8 } } });
});

test("a target needs both whole numbers in range, or neither", () => {
  const bad = [{ sets: "3", reps: "" }, { sets: "", reps: "8" }, { sets: "0", reps: "8" }, { sets: "21", reps: "8" }, { sets: "3", reps: "101" }, { sets: "2.5", reps: "8" }, { sets: "-3", reps: "8" }, { sets: "three", reps: "8" }];
  for (const typed of bad) assertEqual(Logic.parseTargets(["Squat"], { Squat: typed }), { error: "error.target" }, JSON.stringify(typed));
  assertEqual(Logic.parseTargets(["Squat"], { Squat: { sets: "20", reps: "100" } }).error, undefined);
});

test("an exercise listed twice in a routine gets one target", () => {
  assertEqual(Logic.parseTargets(["Squat", "Squat"], { Squat: { sets: "3", reps: "5" } }), { targets: { Squat: { sets: 3, reps: 5 } } });
});

test("saved targets that are damaged or for exercises no longer in the routine are dropped", () => {
  const saved = { "Bench Press": { sets: 3, reps: 8 }, "Squat": { sets: 0, reps: 5 }, "Row": { sets: 3, reps: 8 }, "Curl": "x" };
  assertEqual(Logic.sanitizeTargets(saved, ["Bench Press", "Squat", "Curl"]), { "Bench Press": { sets: 3, reps: 8 } });
  assertEqual([Logic.sanitizeTargets(undefined, ["Squat"]), Logic.sanitizeTargets("text", ["Squat"]), Logic.sanitizeTargets(saved, undefined)], [{}, {}, {}]);
});

test("progress counts today's sets of an exercise against its target", () => {
  const today = [set("2026-10-13", 135, 8), set("2026-10-13", 135, 8), set("2026-10-13", 100, 5, "Squat")];
  assertEqual(Logic.routineProgress(today, "Bench Press", { sets: 3, reps: 8 }), { logged: 2, goal: 3, done: false });
  assertEqual(Logic.routineProgress([...today, set("2026-10-13", 135, 7)], "Bench Press", { sets: 3, reps: 8 }).done, true);
});

test("without a target, one logged set is enough to count an exercise as done", () => {
  assertEqual(Logic.routineProgress([set("2026-10-13", 100, 5, "Squat")], "Squat", undefined), { logged: 1, goal: null, done: true });
  assertEqual(Logic.routineProgress([], "Squat", undefined), { logged: 0, goal: null, done: false });
});

test("renaming or deleting an exercise carries its routine target along", () => {
  const data = {
    entries: [],
    routines: [{ id: "r", name: "Push", exercises: ["Cabel Fly", "Bench Press"], targets: { "Cabel Fly": { sets: 3, reps: 12 }, "Bench Press": { sets: 4, reps: 6 } } }],
    customExercises: { "Cabel Fly": "Chest" },
  };
  const renamed = Logic.renameExercise(data, "Cabel Fly", "Cable Fly", "Chest");
  assertEqual(renamed.routines[0].targets, { "Bench Press": { sets: 4, reps: 6 }, "Cable Fly": { sets: 3, reps: 12 } });
  const merged = Logic.renameExercise(data, "Cabel Fly", "Bench Press", "Chest");
  assertEqual(merged.routines[0].targets, { "Bench Press": { sets: 4, reps: 6 } }, "the existing exercise keeps its own target:");
  assertEqual(Logic.deleteExercise(data, "Cabel Fly").routines[0].targets, { "Bench Press": { sets: 4, reps: 6 } });
});

// ---------- Exercise notes ----------

test("an exercise note is saved trimmed, an empty note removes it, and a long note is cut", () => {
  const notes = Logic.setExerciseNote({}, "Bench Press", "  Seat at 3  ");
  assertEqual(notes, { "Bench Press": "Seat at 3" });
  assertEqual(Logic.setExerciseNote(notes, "Squat", "Belt on"), { "Bench Press": "Seat at 3", "Squat": "Belt on" });
  assertEqual(Logic.setExerciseNote(notes, "Bench Press", "   "), {});
  assertEqual(notes, { "Bench Press": "Seat at 3" }, "the original notes must not change:");
  assertEqual(Logic.setExerciseNote({}, "Squat", "x".repeat(Logic.EXERCISE_NOTE_MAX_LENGTH + 99))["Squat"].length, Logic.EXERCISE_NOTE_MAX_LENGTH);
});

test("bad saved exercise notes are dropped and good ones kept", () => {
  const saved = { "Bench Press": " ok ", "": "no name", "Squat": 5, "Row": "   ", ["x".repeat(101)]: "name too long" };
  assertEqual(Logic.sanitizeExerciseNotes(saved), { "Bench Press": "ok" });
  assertEqual([Logic.sanitizeExerciseNotes(undefined), Logic.sanitizeExerciseNotes("text"), Logic.sanitizeExerciseNotes(null)], [{}, {}, {}]);
});

test("a note follows its exercise through a rename, and a merge keeps the exercise it merges into", () => {
  const data = () => ({
    entries: [],
    routines: [],
    customExercises: { "Cabel Fly": "Chest", "Cable Fly": "Chest" },
    exerciseNotes: { "Cabel Fly": "Handles at 4", "Cable Fly": "Handles at 6", "Bench Press": "Seat at 3" },
  });
  assertEqual(Logic.renameExercise(data(), "Cabel Fly", "Pec Fly", "Chest").exerciseNotes, { "Cable Fly": "Handles at 6", "Bench Press": "Seat at 3", "Pec Fly": "Handles at 4" });
  assertEqual(Logic.renameExercise(data(), "Cabel Fly", "Cable Fly", "Chest").exerciseNotes, { "Cable Fly": "Handles at 6", "Bench Press": "Seat at 3" }, "merging keeps the target's own note:");
  const noTargetNote = data();
  delete noTargetNote.exerciseNotes["Cable Fly"];
  assertEqual(Logic.renameExercise(noTargetNote, "Cabel Fly", "Cable Fly", "Chest").exerciseNotes, { "Bench Press": "Seat at 3", "Cable Fly": "Handles at 4" }, "merging takes the typo's note if the target has none:");
});

test("deleting an exercise deletes its note, and so does moving the last set out of a typo exercise", () => {
  const base = {
    entries: [{ id: "1", exercise: "Cabel Fly", date: "2026-10-01", weight: 30, reps: 10 }],
    routines: [],
    customExercises: { "Cabel Fly": "Chest" },
    exerciseNotes: { "Cabel Fly": "Handles at 4", "Bench Press": "Seat at 3" },
  };
  assertEqual(Logic.deleteExercise(base, "Cabel Fly").exerciseNotes, { "Bench Press": "Seat at 3" });
  const dropped = Logic.updateSetDetails(base, "1", { exercise: "Bench Press", weight: 100, reps: 5 }, "Chest");
  assertEqual([dropped.customExercises, dropped.exerciseNotes], [{}, { "Bench Press": "Seat at 3" }]);
  const stillUsed = { ...base, routines: [{ id: "r", name: "Push", exercises: ["Cabel Fly"] }] };
  assertEqual(Logic.updateSetDetails(stillUsed, "1", { exercise: "Bench Press", weight: 100, reps: 5 }, "Chest").exerciseNotes, { "Cabel Fly": "Handles at 4", "Bench Press": "Seat at 3" });
});

// ---------- Offline status ----------

test("the offline status is ready only with an active worker and saved files, and unavailable where the browser cannot do it", () => {
  const status = (supported, hasWorker, hasFiles) => Logic.offlineStatus({ supported, hasWorker, hasFiles });
  assertEqual([status(true, true, true), status(true, true, false), status(true, false, true), status(true, false, false)], ["ready", "notReady", "notReady", "notReady"]);
  assertEqual([status(false, true, true), status(false, false, false)], ["unavailable", "unavailable"]);
});

// ---------- Barbell exercises ----------

test("the built-in barbell exercises are real exercises, and the others have no plates", () => {
  for (const name of Logic.BARBELL_EXERCISES) {
    if (!(name in Logic.DEFAULT_EXERCISES)) throw new Error(`${name} is not a built-in exercise`);
  }
  const without = ["Incline Dumbbell Press", "Lateral Raise", "Lat Pulldown", "Pull-Up", "Leg Press", "Tricep Pushdown", "Plank (weighted)", "Bicep Curl"];
  assertEqual(without.map((name) => Logic.usesBarbell(name, {})), without.map(() => false));
  assertEqual(["Bench Press", "Deadlift", "Barbell Row", "Squat", "Romanian Deadlift", "Overhead Press"].map((name) => Logic.usesBarbell(name, {})), Array(6).fill(true));
});

test("an exercise someone adds has plates only when it is marked as using a barbell", () => {
  assertEqual([Logic.usesBarbell("Landmine Press", {}), Logic.usesBarbell("Landmine Press", { "Landmine Press": true }), Logic.usesBarbell("Cable Fly", { "Landmine Press": true })], [false, true, false]);
  assertEqual(Logic.sanitizeBarbellExercises({ "Landmine Press": true, "Cable Fly": false, "Row": "yes", "": true, ["x".repeat(101)]: true }), { "Landmine Press": true });
  assertEqual([Logic.sanitizeBarbellExercises(undefined), Logic.sanitizeBarbellExercises("text"), Logic.sanitizeBarbellExercises(null)], [{}, {}, {}]);
});

test("the barbell mark follows a rename as the checkbox says, a merge leaves the target alone, and a delete removes it", () => {
  const data = () => ({
    entries: [],
    routines: [],
    customExercises: { "Landmine Prss": "Shoulders", "Landmine Press": "Shoulders", "Cable Fly": "Chest" },
    exerciseNotes: {},
    barbellExercises: { "Landmine Prss": true, "Landmine Press": true },
  });
  assertEqual(Logic.renameExercise(data(), "Landmine Prss", "Landmine Raise", "Shoulders", true).barbellExercises, { "Landmine Press": true, "Landmine Raise": true });
  assertEqual(Logic.renameExercise(data(), "Landmine Prss", "Landmine Raise", "Shoulders", false).barbellExercises, { "Landmine Press": true });
  assertEqual(Logic.renameExercise(data(), "Landmine Prss", "Cable Fly", "Chest", true).barbellExercises, { "Landmine Press": true }, "merging leaves Cable Fly as it was:");
  assertEqual(Logic.deleteExercise(data(), "Landmine Prss").barbellExercises, { "Landmine Press": true });
});

test("a new exercise made from a set's Edit can be marked as barbell, and a dropped typo loses its mark", () => {
  const base = {
    entries: [{ id: "1", exercise: "Landmine Prss", date: "2026-10-01", weight: 30, reps: 10 }],
    routines: [],
    customExercises: { "Landmine Prss": "Shoulders" },
    exerciseNotes: {},
    barbellExercises: { "Landmine Prss": true },
  };
  const created = Logic.updateSetDetails(base, "1", { exercise: "Landmine Press", weight: 30, reps: 10 }, "Shoulders", true);
  assertEqual(created.barbellExercises, { "Landmine Press": true });
  const notBarbell = Logic.updateSetDetails(base, "1", { exercise: "Cable Fly", weight: 30, reps: 10 }, "Chest", false);
  assertEqual(notBarbell.barbellExercises, {});
});

// ---------- Plate calculator ----------

test("the plates for each side are the biggest ones first, for lb and kg", () => {
  const lb = (target, bar = 45) => Logic.platesPerSide(target, bar, Logic.PLATES.lb).perSide;
  const kg = (target, bar = 20) => Logic.platesPerSide(target, bar, Logic.PLATES.kg).perSide;
  assertEqual([lb(185), lb(135), lb(225), lb(45), lb(55), lb(140)], [[45, 25], [45], [45, 45], [], [5], [45, 2.5]]);
  assertEqual([kg(100), kg(60), kg(22.5), kg(142.5)], [[25, 15], [20], [1.25], [25, 25, 10, 1.25]]);
});

test("a weight the plates cannot make shows the closest load below it", () => {
  const result = Logic.platesPerSide(186, 45, Logic.PLATES.lb);
  assertEqual([result.perSide, result.loaded, result.short], [[45, 25], 185, 1]);
  const exact = Logic.platesPerSide(185, 45, Logic.PLATES.lb);
  assertEqual([exact.loaded, exact.short], [185, 0]);
});

test("a weight under the bar, or no weight, is handled instead of giving nonsense", () => {
  assertEqual(Logic.platesPerSide(30, 45, Logic.PLATES.lb).tooLight, true);
  assertEqual([Logic.platesPerSide(NaN, 45, Logic.PLATES.lb), Logic.platesPerSide(0, 45, Logic.PLATES.lb), Logic.platesPerSide(-5, 45, Logic.PLATES.lb)], [null, null, null]);
});

test("for every weight, the load is the bar plus both sides, never over, and at most one small step under", () => {
  for (const [unit, bar] of [["lb", 45], ["kg", 20]]) {
    const smallestStep = Math.min(...Logic.PLATES[unit]) * 2; // the smallest plate goes on both sides
    for (let target = bar; target <= bar + 400; target += 1.25) {
      const result = Logic.platesPerSide(target, bar, Logic.PLATES[unit]);
      const sum = bar + 2 * result.perSide.reduce((total, plate) => total + plate, 0);
      if (Math.round(sum * 1000) / 1000 !== result.loaded) throw new Error(`${target} ${unit}: the plates add up to ${sum}, not ${result.loaded}`);
      if (result.loaded > target) throw new Error(`${target} ${unit}: loaded ${result.loaded}, which is over`);
      if (result.short < 0 || result.short >= smallestStep) throw new Error(`${target} ${unit}: ${result.short} short is more than one small step`);
    }
  }
});

test("saved bar choices that are not real bars fall back to the usual bar", () => {
  assertEqual(Logic.sanitizeBarWeights({ lb: 35, kg: 15 }), { lb: 35, kg: 15 });
  assertEqual(Logic.sanitizeBarWeights({ lb: 99, kg: "heavy" }), { lb: 45, kg: 20 });
  assertEqual([Logic.sanitizeBarWeights(undefined), Logic.sanitizeBarWeights(null)], [{ lb: 45, kg: 20 }, { lb: 45, kg: 20 }]);
});

// ---------- Strength levels ----------

const kgToLb = (kg) => kg * 2.20462262;

test("the strength tables cover every lift for both sexes, with five rising levels in each bodyweight class", () => {
  assertEqual(Logic.STRENGTH_LIFTS, ["Bench Press", "Squat", "Deadlift", "Overhead Press"]);
  assertEqual(Logic.STRENGTH_SEXES, ["male", "female"]);
  for (const sex of Logic.STRENGTH_SEXES) {
    const centres = STRENGTH_DATA.bodyweightKg[sex];
    if (!centres.every((kg, i) => i === 0 || kg > centres[i - 1])) throw new Error(`${sex} class middles do not rise`);
    for (const lift of Logic.STRENGTH_LIFTS) {
      const rows = STRENGTH_DATA.lifts[lift][sex];
      assertEqual(rows.length, centres.length, `${sex} ${lift} classes:`);
      for (const row of rows) {
        assertEqual(row.length, Logic.STRENGTH_LEVELS.length, `${sex} ${lift} levels:`);
        if (!row.every((value, i) => value > 0 && (i === 0 || value > row[i - 1]))) throw new Error(`${sex} ${lift} does not rise: ${row}`);
      }
    }
  }
});

test("women's level weights are lower than men's at the same bodyweight, for every lift and level", () => {
  for (const lift of Logic.STRENGTH_LIFTS) {
    const men = Logic.strengthThresholds("male", lift, kgToLb(65));
    const women = Logic.strengthThresholds("female", lift, kgToLb(65));
    men.forEach((value, i) => {
      if (women[i] >= value) throw new Error(`${lift} level ${i}: women ${women[i]} is not below men ${value}`);
    });
  }
});

test("level weights come straight from the table at the middle of a class, are blended between classes, and stop at the ends", () => {
  const at = (kg) => Logic.strengthThresholds("male", "Bench Press", kgToLb(kg)).map((value) => Math.round(value * 10) / 10);
  assertEqual(at(78.5), [147, 174.9, 204.2, 235.2, 263.5]); // middle of the 83 kg class
  // 74 kg is 4 of the 8.5 kg between the middles of the 74 and 83 kg classes, so the median blends 181.5 and 204.2.
  assertEqual(at(74)[2], Math.round((181.5 + (204.2 - 181.5) * (4 / 8.5)) * 10) / 10);
  assertEqual(at(40), STRENGTH_DATA.lifts["Bench Press"].male[0]); // lighter than the lightest class
  assertEqual(at(200), STRENGTH_DATA.lifts["Bench Press"].male[7]); // heavier than the heaviest class
});

test("a lift is placed at the highest level whose weight it reaches, with the next target", () => {
  // Male bench at the middle of the 83 kg class: the median is 204.2 lb and the 75th percentile 235.2 lb.
  const result = Logic.strengthLevel("male", "Bench Press", 210, kgToLb(78.5));
  assertEqual([result.level, result.next.level, Math.round(result.next.weight * 10) / 10], ["Intermediate", "Advanced", 235.2]);
});

test("below the first level, at exactly a level, and at the top", () => {
  const bodyweight = kgToLb(78.5);
  assertEqual(Logic.strengthLevel("male", "Bench Press", 100, bodyweight).level, null);
  assertEqual(Logic.strengthLevel("male", "Bench Press", 100, bodyweight).next.level, "Beginner");
  assertEqual(Logic.strengthLevel("male", "Bench Press", 204.2, bodyweight).level, "Intermediate");
  const top = Logic.strengthLevel("male", "Bench Press", 400, bodyweight);
  assertEqual([top.level, top.next], ["Elite", null]);
});

test("no comparison without a sex, a known lift or a bodyweight", () => {
  assertEqual(Logic.strengthLevel("", "Squat", 200, 180), null);
  assertEqual(Logic.strengthLevel("male", "Bicep Curl", 50, 180), null);
  assertEqual(Logic.strengthLevel("male", "Squat", 200, 0), null);
});

test("the latest bodyweight is the one with the newest date", () => {
  assertEqual(Logic.latestBodyweight([{ date: "2026-10-05", weight: 170 }, { date: "2026-10-09", weight: 168 }, { date: "2026-09-01", weight: 175 }]), 168);
  assertEqual(Logic.latestBodyweight([]), null);
});

// ---------- Body measurements ----------

test("lengths convert between inches and centimetres with the weight toggle", () => {
  assertEqual([Logic.lengthUnitFor("lb"), Logic.lengthUnitFor("kg")], ["in", "cm"]);
  assertEqual(Logic.formatLength(Logic.lengthToCm(32, "lb"), "lb"), "32");
  assertEqual(Logic.formatLength(81.28, "lb"), "32");
  assertEqual([Logic.formatLength(81.28, "kg"), Logic.lengthToCm(81.28, "kg")], ["81.3", 81.28]);
});

test("a measurement must be above 0 and at most 300 cm", () => {
  assertEqual([0, -4, NaN, 80, 300, 301].map(Logic.validateMeasurement), ["error.measurement", "error.measurement", "error.measurement", "", "", "error.measurement"]);
});

test("adding a measurement again on the same day replaces it, other names and days are kept", () => {
  const first = Logic.setMeasurement([], { date: "2026-10-01", name: "Waist", cm: 82 });
  const more = Logic.setMeasurement(first, { date: "2026-10-01", name: "Chest", cm: 100 });
  const again = Logic.setMeasurement(more, { date: "2026-10-01", name: "Waist", cm: 81 });
  assertEqual(again.map((m) => [m.name, m.cm]).sort(), [["Chest", 100], ["Waist", 81]]);
  assertEqual(first.length, 1, "the original list must not change:");
});

test("a measurement series has one name only, oldest first", () => {
  const list = [
    { date: "2026-10-05", name: "Waist", cm: 80 },
    { date: "2026-10-01", name: "Waist", cm: 82 },
    { date: "2026-10-03", name: "Chest", cm: 100 },
  ];
  assertEqual(Logic.measurementSeries(list, "Waist"), [{ date: "2026-10-01", value: 82 }, { date: "2026-10-05", value: 80 }]);
});

test("bad saved measurements are dropped", () => {
  const good = { date: "2026-10-01", name: "Waist", cm: 82 };
  const saved = [good, { date: "2026-10-01", name: "Elbow", cm: 30 }, { date: "bad", name: "Waist", cm: 82 }, { date: "2026-10-02", name: "Waist", cm: "82" }, null];
  assertEqual(Logic.sanitizeMeasurements(saved), [good]);
  assertEqual(Logic.sanitizeMeasurements(undefined), []);
});

// ---------- Calendar ----------

test("a month is laid out in whole weeks with the right first weekday", () => {
  // 1 October 2026 is a Thursday.
  const sundayFirst = Logic.monthCells(2026, 9, 0);
  const mondayFirst = Logic.monthCells(2026, 9, 1);
  assertEqual([sundayFirst.length, sundayFirst.indexOf("2026-10-01"), sundayFirst.filter(Boolean).length], [35, 4, 31]);
  assertEqual([mondayFirst.length, mondayFirst.indexOf("2026-10-01")], [35, 3]);
});

test("a month that needs six rows gets six rows, and February has 28 or 29 days", () => {
  assertEqual(Logic.monthCells(2026, 7, 0).length, 42); // August 2026 starts on a Saturday
  assertEqual([Logic.monthCells(2026, 1, 0).filter(Boolean).length, Logic.monthCells(2028, 1, 0).filter(Boolean).length], [28, 29]);
});

test("a week starts on the chosen weekday, whatever date in it is asked", () => {
  // 13 October 2026 is a Tuesday.
  assertEqual([Logic.weekStartOf("2026-10-13", 1), Logic.weekStartOf("2026-10-13", 0), Logic.weekStartOf("2026-10-12", 1)], ["2026-10-12", "2026-10-11", "2026-10-12"]);
  assertEqual([Logic.weekStartOf("2026-10-11", 1), Logic.weekStartOf("2027-01-02", 1)], ["2026-10-05", "2026-12-28"]);
});

test("a weekly streak counts the weeks in a row with a workout, back from this week", () => {
  const days = new Set(["2026-10-12", "2026-10-06", "2026-09-30", "2026-09-14"]);
  assertEqual(Logic.currentWeeklyStreak(days, "2026-10-13", 1), 3);
});

test("a weekly streak is not broken just because this week has no workout yet", () => {
  assertEqual(Logic.currentWeeklyStreak(new Set(["2026-10-06", "2026-09-30"]), "2026-10-13", 1), 2);
});

test("the stat strip counts workout days and working sets this week and last week", () => {
  const entries = [
    { date: "2026-10-13", exercise: "Squat", weight: 225, reps: 5 },
    { date: "2026-10-13", exercise: "Squat", weight: 225, reps: 5 },
    { date: "2026-10-13", exercise: "Squat", weight: 135, reps: 5, warmup: true },
    { date: "2026-10-12", exercise: "Bench Press", weight: 185, reps: 8 },
    { date: "2026-10-08", exercise: "Bench Press", weight: 185, reps: 8 },
    { date: "2026-09-20", exercise: "Bench Press", weight: 175, reps: 8 },
  ];
  assertEqual(Logic.weekAtAGlance(entries, "2026-10-13", 1), { workouts: 2, workoutsLastWeek: 1, sets: 3, setsLastWeek: 1, streak: 2 });
});

test("the dither pattern is dots and gaps, denser where its waves are brighter", () => {
  const width = 64, height = 32;
  const dots = Logic.ditherDots(width, height);
  assertEqual(dots.length, width * height);
  if (![...dots].every((dot) => dot === 0 || dot === 1)) throw new Error("every cell should be 0 or 1");
  const density = dots.reduce((sum, dot) => sum + dot, 0) / dots.length;
  if (density < 0.2 || density > 0.6) throw new Error(`about 40% of cells should be dots, found ${Math.round(density * 100)}%`);
  const quarterBright = (x) => [...Array(height).keys()].reduce((sum, y) => sum + dots[y * width + x], 0);
  if (quarterBright(width / 4) <= quarterBright((3 * width) / 4)) throw new Error("the bright side of the wave should have more dots than the dark side");
});

test("the stat strip shows zeros with no workouts", () => {
  assertEqual(Logic.weekAtAGlance([], "2026-10-13", 1), { workouts: 0, workoutsLastWeek: 0, sets: 0, setsLastWeek: 0, streak: 0 });
});

test("a whole week without a workout ends the streak", () => {
  assertEqual(Logic.currentWeeklyStreak(new Set(["2026-09-30"]), "2026-10-13", 1), 0);
  assertEqual(Logic.currentWeeklyStreak(new Set(), "2026-10-13", 1), 0);
});

test("several workouts in one week count as one week", () => {
  assertEqual(Logic.currentWeeklyStreak(new Set(["2026-10-12", "2026-10-13", "2026-10-14"]), "2026-10-14", 1), 1);
});

test("where the week starts can change the streak, and a streak crosses the new year", () => {
  // Saturday 10 and Sunday 11 October are one week when weeks start on Monday, two when they start on Sunday.
  const weekend = new Set(["2026-10-10", "2026-10-11"]);
  assertEqual([Logic.currentWeeklyStreak(weekend, "2026-10-11", 1), Logic.currentWeeklyStreak(weekend, "2026-10-11", 0)], [1, 2]);
  assertEqual(Logic.currentWeeklyStreak(new Set(["2026-12-30", "2027-01-05"]), "2027-01-06", 1), 2);
});

// ---------- Weekly volume ----------

test("weekly volume counts sets per muscle group in each of the last weeks, newest last", () => {
  const entries = [
    set("2026-10-13", 135, 8), set("2026-10-12", 135, 8), set("2026-10-06", 135, 8), // Chest: 2 this week, 1 before
    set("2026-10-07", 200, 5, "Squat"),
  ];
  const volume = Logic.weeklyVolume(entries, muscleOf, "2026-10-14", 1, 3);
  assertEqual(volume.weeks, ["2026-09-28", "2026-10-05", "2026-10-12"]);
  assertEqual(volume.groups.map((g) => [g.group, g.counts]), [["Chest", [0, 1, 2]], ["Legs", [0, 1, 0]]]);
});

test("weekly volume leaves out sets older than the chart, but still lists the group", () => {
  const volume = Logic.weeklyVolume([set("2026-01-05", 135, 8)], muscleOf, "2026-10-14", 1);
  assertEqual([volume.weeks.length, volume.groups.map((g) => g.group), volume.groups[0].counts.every((n) => n === 0)], [8, ["Chest"], true]);
});

test("weekly volume follows where the week starts, and an empty log gives no groups", () => {
  // Sunday 11 October belongs to the week of 5 October when weeks start on Monday, and starts a new one on Sunday.
  const sunday = [set("2026-10-11", 135, 8)];
  const mondayWeeks = Logic.weeklyVolume(sunday, muscleOf, "2026-10-14", 1, 2).groups[0].counts;
  const sundayWeeks = Logic.weeklyVolume(sunday, muscleOf, "2026-10-14", 0, 2).groups[0].counts;
  assertEqual([mondayWeeks, sundayWeeks], [[1, 0], [0, 1]]);
  assertEqual(Logic.weeklyVolume([], muscleOf, "2026-10-14", 1).groups, []);
});

// ---------- Merging a backup ----------

const emptyData = () => ({
  entries: [], bodyweights: [], measurements: [], routines: [], notes: {}, customExercises: {}, exerciseNotes: {},
  barbellExercises: {}, routineSwaps: {}, unit: "lb", language: "en",
});
const setWithId = (id, date = "2026-10-01") => ({ id, date, exercise: "Bench Press", weight: 135, reps: 8 });

test("merging adds the sets this device lacks and keeps the ones it has", () => {
  const mine = { ...emptyData(), entries: [setWithId("1"), setWithId("2")] };
  const theirs = { ...emptyData(), entries: [setWithId("2"), setWithId("3")] };
  const merged = Logic.mergeBackup(mine, theirs);
  assertEqual([merged.data.entries.map((e) => e.id), merged.counts.sets], [["1", "2", "3"], 1]);
});

test("merging the same backup twice changes nothing the second time", () => {
  const mine = { ...emptyData(), notes: { "2026-10-01": "Felt strong" } };
  const theirs = {
    ...emptyData(),
    entries: [setWithId("3")], bodyweights: [{ date: "2026-10-01", weight: 180 }],
    measurements: [{ date: "2026-10-01", name: "Waist", cm: 80 }],
    routines: [{ id: "r1", name: "Push", exercises: ["Bench Press"] }],
    notes: { "2026-10-01": "Slept badly" }, customExercises: { Wrist: "Arms" }, exerciseNotes: { Squat: "Seat at 3" },
    meals: [{ id: "m1", date: "2026-10-01", type: "lunch", foods: [{ name: "Rice", category: "carb", carbs: 45 }] }],
    foodLibrary: [{ name: "Rice", category: "carb", carbs: 45 }],
  };
  const once = Logic.mergeBackup(mine, theirs);
  assertEqual(once.counts, { sets: 1, bodyweights: 1, measurements: 1, routines: 1, meals: 1, notes: 1, exercises: 1 });
  const twice = Logic.mergeBackup(once.data, theirs);
  assertEqual(twice.counts, { sets: 0, bodyweights: 0, measurements: 0, routines: 0, meals: 0, notes: 0, exercises: 0 });
  assertEqual(twice.data, once.data);
});

test("on a clash this device wins, and notes for the same day are kept together", () => {
  const mine = {
    ...emptyData(),
    bodyweights: [{ date: "2026-10-01", weight: 180 }],
    measurements: [{ date: "2026-10-01", name: "Waist", cm: 80 }],
    routines: [{ id: "r1", name: "Push (mine)", exercises: ["Bench Press"] }],
    customExercises: { Wrist: "Arms" }, notes: { "2026-10-01": "Felt strong" }, unit: "kg", language: "fr",
  };
  const theirs = {
    ...emptyData(),
    bodyweights: [{ date: "2026-10-01", weight: 200 }],
    measurements: [{ date: "2026-10-01", name: "Waist", cm: 90 }],
    routines: [{ id: "r1", name: "Push (theirs)", exercises: ["Squat"] }],
    customExercises: { Wrist: "Chest" }, notes: { "2026-10-01": "Slept badly" }, unit: "lb", language: "en",
  };
  const { data } = Logic.mergeBackup(mine, theirs);
  assertEqual([data.bodyweights[0].weight, data.measurements[0].cm, data.routines[0].name, data.customExercises.Wrist], [180, 80, "Push (mine)", "Arms"]);
  assertEqual([data.unit, data.language], ["kg", "fr"]);
  assertEqual(data.notes["2026-10-01"], "Felt strong\nSlept badly");
});

test("merging brings in swaps, barbell marks and exercise notes this device does not have", () => {
  const mine = { ...emptyData(), barbellExercises: { Wrist: true } };
  const theirs = { ...emptyData(), barbellExercises: { Rack: true }, routineSwaps: { "2026-10-01": { r1: { 0: "Squat" } } }, exerciseNotes: { Squat: "Low bar" } };
  const { data } = Logic.mergeBackup(mine, theirs);
  assertEqual([data.barbellExercises, data.routineSwaps, data.exerciseNotes], [{ Rack: true, Wrist: true }, theirs.routineSwaps, { Squat: "Low bar" }]);
});

// ---------- Measurements named by the user ----------

test("a custom measurement name must be new, short, and not copy a built-in one in any language", () => {
  const check = (name, custom = [], shown = ["Cuello"], ignore = "") => Logic.validateCustomMeasurementName(name, custom, shown, ignore);
  assertEqual(check("Wrist"), "");
  assertEqual([check("   "), check("x".repeat(31)), check("x".repeat(30))], ["error.measureName", "error.measureNameLong", ""]);
  assertEqual([check("neck"), check("LeftArm"), check("cuello")], Array(3).fill("error.measureNameTaken"));
  assertEqual([check("wrist", ["Wrist"]), check("Wrist", ["Wrist"], ["Cuello"], "Wrist")], ["error.measureNameTaken", ""]);
});

test("saved custom names are cleaned up: repeats, built-in names and overlong names are dropped", () => {
  assertEqual(Logic.sanitizeCustomMeasurements(["Wrist", " wrist ", "Neck", "x".repeat(31), 5, "  Biceps   flexed "]), ["Wrist", "Biceps flexed"]);
  assertEqual(Logic.sanitizeCustomMeasurements("nope"), []);
});

test("custom measurements are offered after the built-in ones, and their readings are only kept while the name exists", () => {
  const readings = [{ date: "2026-10-01", name: "Wrist", cm: 17 }, { date: "2026-10-01", name: "Ghost", cm: 9 }];
  const choices = Logic.measurementChoices([], ["Wrist", "Ankle"]);
  assertEqual(choices.slice(-2), ["Ankle", "Wrist"]);
  assertEqual(choices.includes("Neck"), true);
  assertEqual(Logic.sanitizeMeasurements(readings, ["Wrist"]).map((m) => m.name), ["Wrist"]);
  assertEqual(Logic.sanitizeMeasurements(readings).length, 0);
});

test("renaming a custom measurement keeps its readings, and deleting one removes them", () => {
  const data = {
    customMeasurements: ["Wrist", "Ankle"],
    measurements: [{ date: "2026-10-01", name: "Wrist", cm: 17 }, { date: "2026-10-02", name: "Wrist", cm: 17.5 }, { date: "2026-10-01", name: "Ankle", cm: 22 }, { date: "2026-10-01", name: "Waist", cm: 80 }],
  };
  const renamed = Logic.renameCustomMeasurement(data, "Wrist", "  Left   wrist ");
  assertEqual(renamed.customMeasurements, ["Left wrist", "Ankle"]);
  assertEqual(renamed.measurements.map((m) => m.name), ["Left wrist", "Left wrist", "Ankle", "Waist"]);
  const deleted = Logic.deleteCustomMeasurement(data, "Wrist");
  assertEqual([deleted.customMeasurements, deleted.measurements.map((m) => m.name)], [["Ankle"], ["Ankle", "Waist"]]);
});

test("merging a backup adds the custom measurement names this device lacks, ignoring letter case", () => {
  const mine = { ...emptyData(), customMeasurements: ["Wrist"] };
  const theirs = { ...emptyData(), customMeasurements: ["wrist", "Ankle"], measurements: [{ date: "2026-10-01", name: "Ankle", cm: 22 }] };
  const { data, counts } = Logic.mergeBackup(mine, theirs);
  assertEqual([data.customMeasurements, counts.measurements], [["Wrist", "Ankle"], 1]);
});

// ---------- Left and right measurements ----------

test("the old Upper arm and Thigh measurements are only offered while they have readings", () => {
  const none = Logic.measurementChoices([{ date: "2026-10-01", name: "Waist", cm: 80 }]);
  assertEqual([none.includes("Arm"), none.includes("Thigh"), none.includes("LeftArm"), none.includes("RightCalf"), none.includes("Shoulders")], [false, false, true, true, true]);
  const kept = Logic.measurementChoices([{ date: "2026-10-01", name: "Arm", cm: 33 }]);
  assertEqual([kept.includes("Arm"), kept.includes("Thigh")], [true, false]);
});

test("left and right readings are compared using each side's latest reading", () => {
  const readings = [
    { date: "2026-09-01", name: "LeftArm", cm: 30 }, { date: "2026-10-01", name: "LeftArm", cm: 33 },
    { date: "2026-10-02", name: "RightArm", cm: 34.5 },
  ];
  assertEqual(Logic.leftRightGap(readings, "LeftArm"), { bigger: "right", cm: 1.5 });
  assertEqual(Logic.leftRightGap(readings, "RightArm"), { bigger: "right", cm: 1.5 });
  assertEqual(Logic.leftRightGap([...readings, { date: "2026-10-03", name: "RightArm", cm: 32 }], "LeftArm"), { bigger: "left", cm: 1 });
  assertEqual(Logic.leftRightGap([{ date: "2026-10-03", name: "LeftCalf", cm: 38 }, { date: "2026-10-03", name: "RightCalf", cm: 38 }], "RightCalf"), { bigger: "same", cm: 0 });
});

test("there is no left and right comparison until both sides have a reading, or for a measurement with no sides", () => {
  assertEqual(Logic.leftRightGap([{ date: "2026-10-01", name: "LeftArm", cm: 33 }], "LeftArm"), null);
  assertEqual(Logic.leftRightGap([{ date: "2026-10-01", name: "Waist", cm: 80 }], "Waist"), null);
  assertEqual(Logic.leftRightGap([{ date: "2026-10-01", name: "Arm", cm: 33 }], "Arm"), null);
});

test("saved readings for the new measurements are kept, and unknown names are dropped", () => {
  const saved = [{ date: "2026-10-01", name: "RightThigh", cm: 60 }, { date: "2026-10-01", name: "Elbow", cm: 30 }, { date: "2026-10-01", name: "Arm", cm: 33 }];
  assertEqual(Logic.sanitizeMeasurements(saved).map((m) => m.name), ["RightThigh", "Arm"]);
});

// ---------- Swapping a routine exercise for one day ----------

const pushRoutine = { id: "r1", exercises: ["Bench Press", "Overhead Press", "Bench Press"] };
const knownForSwaps = ["Bench Press", "Overhead Press", "Incline Press"];

test("a swap replaces one slot of the routine and leaves the others alone", () => {
  const slots = Logic.routineSlots(pushRoutine, { 2: "Incline Press" }, knownForSwaps);
  assertEqual(slots.map((s) => [s.exercise, s.original, s.swapped]), [
    ["Bench Press", "Bench Press", false], ["Overhead Press", "Overhead Press", false], ["Incline Press", "Bench Press", true],
  ]);
});

test("a swap to an exercise that no longer exists is ignored", () => {
  assertEqual(Logic.routineSlots(pushRoutine, { 0: "Gone" }, knownForSwaps)[0].exercise, "Bench Press");
  assertEqual(Logic.routineSlots(pushRoutine, undefined, knownForSwaps).every((s) => !s.swapped), true);
});

test("setting and undoing a swap changes only that day, and leaves the old data as it was", () => {
  const before = { "2026-10-23": { r1: { 0: "Incline Press" } } };
  const swapped = Logic.setRoutineSwap(before, "2026-10-24", "r1", 1, "Incline Press");
  assertEqual(swapped["2026-10-24"], { r1: { 1: "Incline Press" } });
  assertEqual(before, { "2026-10-23": { r1: { 0: "Incline Press" } } });
  assertEqual(Logic.setRoutineSwap(swapped, "2026-10-24", "r1", 1, null), before);
});

test("only the most recent days of swaps are kept", () => {
  let swaps = {};
  for (let day = 1; day <= 20; day += 1) swaps = Logic.setRoutineSwap(swaps, `2026-09-${String(day).padStart(2, "0")}`, "r1", 0, "Incline Press");
  const days = Object.keys(swaps);
  assertEqual([days.length, days[0], days[days.length - 1]], [14, "2026-09-07", "2026-09-20"]);
});

test("saved swaps that are not well formed are dropped", () => {
  assertEqual(Logic.sanitizeRoutineSwaps({ "2026-10-24": { r1: { 0: "Incline Press", x: "Squat", 1: 5 } }, nope: { r1: { 0: "Squat" } }, "2026-10-25": 3 }), {
    "2026-10-24": { r1: { 0: "Incline Press" } },
  });
  assertEqual(Logic.sanitizeRoutineSwaps(null), {});
});

// ---------- Diet: calorie target and weekly check ----------

const manPlan = { age: 30, heightCm: 180, activity: "light", goal: "maintain", pace: 1, adjust: 0 };

test("resting calories follow the Mifflin-St Jeor formula for men and women", () => {
  assertEqual(Logic.restingCalories("male", 80, 180, 30), 1780); // 800 + 1125 - 150 + 5
  assertEqual(Logic.restingCalories("female", 80, 180, 30), 1614); // the same, minus 161 instead of plus 5
});

test("the calorie target is maintenance plus or minus what the goal asks, with protein from bodyweight", () => {
  const weightLb = 80 * 2.20462262;
  const maintain = Logic.calorieTarget(manPlan, "male", weightLb);
  assertEqual([maintain.maintenance, maintain.goalChange, maintain.target, maintain.protein], [2450, 0, 2450, 141]);
  // Bulking at the steady pace of 0.5 lb a week is 250 more calories a day; cutting at 1 lb is 500 fewer.
  assertEqual(Logic.calorieTarget({ ...manPlan, goal: "bulk", pace: 1 }, "male", weightLb).target, 2700);
  assertEqual(Logic.calorieTarget({ ...manPlan, goal: "cut", pace: 1 }, "male", weightLb).target, 1950);
  assertEqual(Logic.calorieTarget({ ...manPlan, adjust: -100 }, "male", weightLb).target, 2350);
});

test("a target under the safety floor is flagged, and there is no target until everything is filled in", () => {
  const small = { age: 40, heightCm: 150, activity: "sedentary", goal: "cut", pace: 2, adjust: 0 };
  const result = Logic.calorieTarget(small, "female", 100);
  assertEqual([result.belowFloor, result.floor], [true, 1200]);
  assertEqual(Logic.calorieTarget(manPlan, "male", 180).belowFloor, false);
  for (const missing of [[{ ...manPlan, age: null }, "male", 180], [{ ...manPlan, heightCm: null }, "male", 180], [manPlan, "", 180], [manPlan, "male", 0]]) {
    assertEqual(Logic.calorieTarget(...missing), null);
  }
});

test("saved diet details that are wrong fall back to the defaults, and good ones are kept", () => {
  assertEqual(Logic.sanitizeDiet(null), Logic.DEFAULT_DIET);
  assertEqual(Logic.sanitizeDiet({ age: 5, heightCm: 20, activity: "extreme", goal: "feast", pace: 9, adjust: 9999 }), Logic.DEFAULT_DIET);
  const good = { age: 25, heightCm: 178, activity: "active", goal: "bulk", pace: 2, adjust: -150 };
  assertEqual(Logic.sanitizeDiet(good), good);
});

test("age and height are checked", () => {
  assertEqual([Logic.validateAge(30), Logic.validateAge(13), Logic.validateAge(101), Logic.validateAge(30.5), Logic.validateAge(NaN)], ["", "error.age", "error.age", "error.age", "error.age"]);
  assertEqual([Logic.validateHeight(180), Logic.validateHeight(99), Logic.validateHeight(251), Logic.validateHeight(NaN)], ["", "error.height", "error.height", "error.height"]);
});

test("a height in centimetres converts to feet and inches and back, carrying whole feet", () => {
  assertEqual(Logic.cmToFeetInches(177.8), { feet: 5, inches: 10 });
  assertEqual(Logic.cmToFeetInches(182.88), { feet: 6, inches: 0 });
  assertEqual(Logic.cmToFeetInches(182.85), { feet: 6, inches: 0 }); // 71.99 in rounds up to the next foot
  assertEqual(Logic.cmToFeetInches(175), { feet: 5, inches: 8.9 });
  assertEqual(Math.round(Logic.feetInchesToCm(5, 10) * 10) / 10, 177.8);
  assertEqual(Math.round(Logic.feetInchesToCm(5, undefined) * 10) / 10, 152.4);
  assertEqual(Math.round(Logic.feetInchesToCm(undefined, 70) * 10) / 10, 177.8);
});

test("the weight trend is the weekly change over the last three weeks, and needs enough readings", () => {
  const weights = [{ date: "2026-10-01", weight: 180 }, { date: "2026-10-08", weight: 180.5 }, { date: "2026-10-15", weight: 181 }, { date: "2026-10-22", weight: 181.5 }];
  const trend = Logic.weightTrend([{ date: "2026-08-01", weight: 150 }, ...weights], "2026-10-22");
  assertEqual([Math.round(trend.perWeek * 100) / 100, trend.count, trend.days], [0.5, 4, 21]);
  assertEqual(Logic.weightTrend(weights.slice(0, 2), "2026-10-22"), null); // two readings are not a trend
  assertEqual(Logic.weightTrend([{ date: "2026-10-18", weight: 180 }, { date: "2026-10-20", weight: 181 }, { date: "2026-10-22", weight: 182 }], "2026-10-22"), null); // too close together
});

test("the weekly check suggests more or fewer calories, in steps of 50, and calls a close match on track", () => {
  assertEqual(Logic.adjustmentSuggestion(0.5, 1.2), { status: "adjust", change: -350 }); // gaining too fast: eat less
  assertEqual(Logic.adjustmentSuggestion(-1, -0.4), { status: "adjust", change: -300 }); // cutting too slowly: eat less
  assertEqual(Logic.adjustmentSuggestion(0.5, -0.4), { status: "adjust", change: 450 }); // not gaining: eat more
  assertEqual(Logic.adjustmentSuggestion(0.5, 0.45), { status: "onTrack" });
  assertEqual(Logic.adjustmentSuggestion(1, -2).change, Logic.MAX_ADJUSTMENT); // never more than the cap
});

// ---------- Warm-up sets ----------

test("warm-up sets ramp up to the working weight with fewer reps, using weights the plates can make", () => {
  assertEqual(Logic.warmupSets(135, 45, Logic.PLATES.lb), [
    { weight: 45, reps: 10 }, { weight: 65, reps: 5 }, { weight: 90, reps: 3 }, { weight: 110, reps: 1 },
  ]);
  assertEqual(Logic.warmupSets(100, 20, Logic.PLATES.kg), [
    { weight: 20, reps: 10 }, { weight: 50, reps: 5 }, { weight: 70, reps: 3 }, { weight: 85, reps: 1 },
  ]);
});

test("warm-up steps that repeat a weight are dropped, so a light lift gets a short ramp", () => {
  assertEqual(Logic.warmupSets(75, 45, Logic.PLATES.lb), [
    { weight: 45, reps: 10 }, { weight: 50, reps: 3 }, { weight: 60, reps: 1 },
  ]);
});

test("a working weight within one and a half bars needs no warm-up", () => {
  assertEqual(Logic.warmupSets(65, 45, Logic.PLATES.lb), []);
  assertEqual(Logic.warmupSets(45, 45, Logic.PLATES.lb), []);
  assertEqual(Logic.warmupSets(30, 20, Logic.PLATES.kg), []);
});

test("every warm-up weight is lighter than the working weight and the weights only go up", () => {
  for (const unit of ["lb", "kg"]) {
    const bar = Logic.DEFAULT_BARS[unit];
    for (let weight = bar; weight <= bar + 400; weight += 2.5) {
      const sets = Logic.warmupSets(weight, bar, Logic.PLATES[unit]);
      const weights = sets.map((s) => s.weight);
      if (weights.some((w, i) => w >= weight || (i > 0 && w <= weights[i - 1]))) throw new Error(`bad ramp for ${weight} ${unit}`);
    }
  }
});

test("working sets leave out warm-ups, so they never count as a record", () => {
  const entries = [set("2026-10-01", 135, 8), { ...set("2026-10-02", 300, 1), warmup: true }];
  assertEqual(Logic.workingSets(entries).length, 1);
  assertEqual(Logic.personalRecords(Logic.workingSets(entries))[0].weight, 135);
});

// ---------- Personal records ----------

test("a personal record is the heaviest weight, dated the first time it was lifted", () => {
  const entries = [set("2026-10-10", 140, 6), set("2026-10-01", 135, 8), set("2026-10-05", 140, 8), set("2026-10-05", 140, 5)];
  assertEqual(Logic.personalRecords(entries), [{ exercise: "Bench Press", weight: 140, reps: 8, date: "2026-10-05" }]);
});

test("the reps shown are the most done at the record weight on its first day", () => {
  const entries = [set("2026-10-05", 140, 5), set("2026-10-05", 140, 8), set("2026-10-02", 135, 12)];
  assertEqual(Logic.personalRecords(entries)[0].reps, 8);
});

test("personal records list the newest record first, one per exercise", () => {
  const entries = [set("2026-10-01", 200, 5, "Squat"), set("2026-10-09", 135, 8), set("2026-10-09", 100, 8, "Barbell Row")];
  assertEqual(Logic.personalRecords(entries).map((r) => [r.exercise, r.date]), [
    ["Barbell Row", "2026-10-09"], ["Bench Press", "2026-10-09"], ["Squat", "2026-10-01"],
  ]);
});

test("exercises logged with no weight have no personal record", () => {
  assertEqual(Logic.personalRecords([set("2026-10-01", 0, 12, "Pull-up")]), []);
  assertEqual(Logic.personalRecords([]), []);
});

// ---------- Workout notes ----------

test("a note is saved for its day, trimmed, and an empty note removes it", () => {
  const notes = Logic.setNote({}, "2026-10-11", "  Slept badly  ");
  assertEqual(notes, { "2026-10-11": "Slept badly" });
  assertEqual(Logic.setNote(notes, "2026-10-12", "Felt strong"), { "2026-10-11": "Slept badly", "2026-10-12": "Felt strong" });
  assertEqual(Logic.setNote(notes, "2026-10-11", "   "), {});
  assertEqual(notes, { "2026-10-11": "Slept badly" }, "the original notes must not change:");
});

test("a very long note is cut to the limit", () => {
  const note = Logic.setNote({}, "2026-10-11", "x".repeat(Logic.NOTE_MAX_LENGTH + 500))["2026-10-11"];
  assertEqual(note.length, Logic.NOTE_MAX_LENGTH);
});

test("bad saved notes are dropped and good ones kept", () => {
  assertEqual(Logic.sanitizeNotes({ "2026-10-11": " ok ", yesterday: "bad date", "2026-10-12": 5, "2026-10-13": "  " }), { "2026-10-11": "ok" });
  assertEqual([Logic.sanitizeNotes(undefined), Logic.sanitizeNotes("text"), Logic.sanitizeNotes(null)], [{}, {}, {}]);
});

// ---------- Estimated one-rep max ----------

test("the one-rep max estimate follows the Epley formula", () => {
  assertEqual(Logic.estimateOneRepMax(200, 1), 200);
  assertEqual(Logic.estimateOneRepMax(150, 6), 180);
  assertEqual(Math.round(Logic.estimateOneRepMax(145, 8) * 10) / 10, 183.7);
});

test("the best estimate comes from whichever set gives the highest number, not the heaviest", () => {
  const entries = [set("2026-10-01", 145, 3), set("2026-10-05", 130, 12), set("2026-10-06", 100, 5, "Squat")];
  const best = Logic.bestOneRepMax(entries, "Bench Press");
  assertEqual([best.weight, best.reps, best.date], [130, 12, "2026-10-05"]);
});

test("sets over 12 reps and sets with no weight give no estimate", () => {
  const entries = [set("2026-10-01", 100, 20), set("2026-10-02", 0, 10, "Pull-Up")];
  assertEqual([Logic.bestOneRepMax(entries, "Bench Press"), Logic.bestOneRepMax(entries, "Pull-Up")], [null, null]);
  assertEqual(Logic.oneRepMaxSeries(entries, "Bench Press"), []);
});

test("the estimate series has the best estimate for each day, oldest first", () => {
  const entries = [set("2026-10-02", 150, 6), set("2026-10-01", 100, 1), set("2026-10-02", 140, 2)];
  assertEqual(Logic.oneRepMaxSeries(entries, "Bench Press"), [
    { date: "2026-10-01", value: 100 },
    { date: "2026-10-02", value: 180 },
  ]);
});

// ---------- New records ----------

test("the best weight is the heaviest set of that exercise only", () => {
  const entries = [set("2026-10-01", 135, 8), set("2026-10-02", 145, 3), set("2026-10-02", 300, 5, "Squat")];
  assertEqual([Logic.bestWeight(entries, "Bench Press"), Logic.bestWeight(entries, "Squat"), Logic.bestWeight(entries, "Deadlift")], [145, 300, null]);
});

test("a set heavier than the best is a record; matching it or the first ever set is not", () => {
  assertEqual([Logic.isNewRecord(145, 150), Logic.isNewRecord(145, 145), Logic.isNewRecord(145, 100), Logic.isNewRecord(null, 100)], [true, false, false, false]);
});

// ---------- Editing a set ----------

const editData = () => ({
  entries: [
    { id: "a", ...set("2026-10-01", 135, 8) },
    { id: "b", ...set("2026-10-01", 30, 10, "Cabel Fly") },
    { id: "c", ...set("2026-10-02", 35, 10, "Cabel Fly") },
  ],
  routines: [],
  customExercises: { "Cabel Fly": "Chest" },
});

test("editing a set changes only that set's weight and reps", () => {
  const data = editData();
  const result = Logic.updateSetDetails(data, "a", { exercise: "Bench Press", weight: 140, reps: 6 }, "Chest");
  assertEqual(result.entries.map((e) => [e.id, e.exercise, e.weight, e.reps]), [["a", "Bench Press", 140, 6], ["b", "Cabel Fly", 30, 10], ["c", "Cabel Fly", 35, 10]]);
  assertEqual([result.moved, result.customExercises], [false, { "Cabel Fly": "Chest" }]);
  assertEqual(data.entries[0].weight, 135, "the original list must not change:");
});

test("changing a set's name to a known exercise moves just that set, whatever the letter case", () => {
  const result = Logic.updateSetDetails(editData(), "b", { exercise: "  bench PRESS ", weight: 100, reps: 5 }, "Arms");
  assertEqual(result.entries.map((e) => e.exercise), ["Bench Press", "Bench Press", "Cabel Fly"]);
  assertEqual([result.moved, result.exercise], [true, "Bench Press"]);
  assertEqual(result.customExercises, { "Cabel Fly": "Chest" }, "the typo still has a set, so it stays:");
});

test("moving the last set of a typo'd exercise away drops that exercise, unless a routine uses it", () => {
  const data = editData();
  data.entries = data.entries.filter((e) => e.id !== "c");
  const dropped = Logic.updateSetDetails(data, "b", { exercise: "Bench Press", weight: 100, reps: 5 }, "Chest");
  assertEqual(dropped.customExercises, {});
  data.routines = [{ id: "r", name: "Push", exercises: ["Cabel Fly"] }];
  const kept = Logic.updateSetDetails(data, "b", { exercise: "Bench Press", weight: 100, reps: 5 }, "Chest");
  assertEqual(kept.customExercises, { "Cabel Fly": "Chest" });
});

test("changing a set to a name nobody knows creates a custom exercise in the chosen group", () => {
  const result = Logic.updateSetDetails(editData(), "a", { exercise: "Cable Fly", weight: 20, reps: 12 }, "Arms");
  assertEqual([result.entries[0].exercise, result.moved], ["Cable Fly", true]);
  assertEqual(result.customExercises, { "Cabel Fly": "Chest", "Cable Fly": "Arms" });
});

// ---------- Backup and restore ----------

const sampleSaved = { entries: [set("2026-10-01", 135, 8)], bodyweights: [{ date: "2026-10-01", weight: 170 }], unit: "kg" };

test("a backup file reads back to exactly the data that was saved", () => {
  const text = JSON.stringify(Logic.makeBackup(sampleSaved, "2026-10-02T09:00:00.000Z"));
  assertEqual(Logic.parseBackup(text), { data: sampleSaved, exportedAt: "2026-10-02T09:00:00.000Z" });
});

test("a backup of an empty app can be restored", () => {
  const text = JSON.stringify(Logic.makeBackup({ entries: [], bodyweights: [] }, "2026-10-02T09:00:00.000Z"));
  assertEqual(Logic.parseBackup(text).error, undefined);
});

test("files that are not a backup from this app are refused", () => {
  const refused = [
    "not json at all",
    "null",
    JSON.stringify({ entries: [], bodyweights: [] }), // raw data without the backup label
    JSON.stringify({ app: "some-other-app", version: 1, data: { entries: [], bodyweights: [] } }),
    JSON.stringify({ app: "one-workout-a-day", version: 1, data: { entries: "oops", bodyweights: [] } }),
  ];
  assertEqual(refused.map((text) => Logic.parseBackup(text).error), Array(refused.length).fill("error.backupFile"));
});

test("a backup with a damaged workout is refused instead of half-restored", () => {
  const bad = { ...sampleSaved, entries: [set("2026-10-01", 135, 8), { exercise: "Squat", date: "yesterday", weight: "heavy", reps: 5 }] };
  assertEqual(Logic.parseBackup(JSON.stringify(Logic.makeBackup(bad, "2026-10-02"))).error, "error.backupFile");
});

test("a backup from a newer version of the app is refused with its own message", () => {
  const text = JSON.stringify({ ...Logic.makeBackup(sampleSaved, "2026-10-02"), version: 99 });
  assertEqual(Logic.parseBackup(text).error, "error.backupNewer");
});

// ---------- Home screen ----------

// Reads a PNG file's header: is it really a PNG, and how many pixels wide and tall?
async function pngInfo(url) {
  const bytes = new DataView(await (await fetch(url, { cache: "no-store" })).arrayBuffer());
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  return { isPng: signature.every((value, index) => bytes.getUint8(index) === value), width: bytes.getUint32(16), height: bytes.getUint32(20) };
}

test("the app description names the app and its icons are real pictures of the size it promises", async () => {
  const manifest = await (await fetch("manifest.webmanifest", { cache: "no-store" })).json();
  assertEqual([manifest.name, manifest.short_name, manifest.display, manifest.start_url], ["One Workout a Day", "One Workout", "standalone", "./"]);
  for (const icon of manifest.icons) {
    const [width, height] = icon.sizes.split("x").map(Number);
    const info = await pngInfo(icon.src);
    assertEqual([info.isPng, info.width, info.height], [true, width, height], icon.src);
  }
  const sizes = manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose}`);
  for (const wanted of ["192x192 any", "512x512 any", "512x512 maskable"]) {
    if (!sizes.includes(wanted)) throw new Error(`no ${wanted} icon`);
  }
});

test("the page links its app description and a 180 pixel iPhone icon, and opens full screen when added", async () => {
  const page = await (await fetch("index.html", { cache: "no-store" })).text();
  for (const needed of ['rel="manifest" href="manifest.webmanifest"', 'rel="apple-touch-icon" href="apple-touch-icon.png"', 'name="apple-mobile-web-app-capable" content="yes"', 'name="apple-mobile-web-app-title"', 'name="theme-color"']) {
    if (!page.includes(needed)) throw new Error(`index.html is missing ${needed}`);
  }
  const icon = await pngInfo("apple-touch-icon.png");
  assertEqual([icon.isPng, icon.width, icon.height], [true, 180, 180]);
});

// ---------- Offline use ----------

test("sw.js saves every file the page loads, so the app can start with no connection", async () => {
  const page = await (await fetch("index.html", { cache: "no-store" })).text();
  // The published site adds ?v=<code> to each link (see publish.py), so allow for it.
  const loaded = [...page.matchAll(/(?:src|href)="([\w.-]+\.(?:js|css))(?:\?v=\w+)?"/g)].map((match) => match[1]);
  const worker = await (await fetch("sw.js", { cache: "no-store" })).text();
  const missing = loaded.filter((file) => !worker.includes(`"${file}"`));
  if (loaded.length < 10) throw new Error(`expected to find the page's files, found ${loaded.length}`);
  if (missing.length) throw new Error(`sw.js does not list: ${missing.join(", ")}`);
  if (!worker.includes('"index.html"')) throw new Error("sw.js does not list index.html");
});

// These run sw.js itself against a pretend network and a pretend cache, because a test page cannot
// switch a real connection off. The pretend site is `files` (path -> text); change it to "update" the
// site, and set `online.on = false` to take the connection away.
async function startWorker() {
  const source = await (await fetch("sw.js", { cache: "no-store" })).text();
  const listed = [...source.match(/APP_FILES = \[([\s\S]*?)\]/)[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  const files = {};
  for (const name of listed) files[name === "./" ? "/app/" : `/app/${name}`] = `${name} v1`;
  const online = { on: true };
  const saved = new Map();
  const handlers = {};
  const fakeCaches = {
    open: async () => ({
      put: async (key, response) => saved.set(key, response.clone()),
      match: async (key) => (saved.has(key) ? saved.get(key).clone() : undefined),
    }),
    keys: async () => [],
    delete: async () => true,
  };
  const fakeSelf = {
    location: new URL("https://example.test/app/sw.js"),
    addEventListener: (type, handler) => (handlers[type] = handler),
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  const fakeFetch = async (request) => {
    if (!online.on) throw new TypeError("Failed to fetch");
    const path = new URL(request.url || String(request)).pathname;
    return path in files ? new Response(files[path]) : new Response("missing", { status: 404 });
  };
  new Function("self", "caches", "fetch", source)(fakeSelf, fakeCaches, fakeFetch);

  let installing;
  handlers.install({ waitUntil: (work) => (installing = work) });
  await installing;
  return {
    files,
    online,
    listed,
    saved,
    // The worker's answer text for a request, or null if it leaves the request to the browser.
    async ask(url, { method = "GET", mode = "no-cors" } = {}) {
      let answer = null;
      handlers.fetch({ request: { url, method, mode }, respondWith: (work) => (answer = work) });
      return answer === null ? null : (await answer).text();
    },
  };
}

test("installing saves a copy of every file in the worker's list", async () => {
  const worker = await startWorker();
  assertEqual(worker.saved.size, worker.listed.length);
  assertEqual(worker.listed.length > 10, true);
});

test("online the worker serves the newest file and refreshes its copy; offline it serves that copy", async () => {
  const worker = await startWorker();
  assertEqual(await worker.ask("https://example.test/app/app.js?v=111"), "app.js v1");
  worker.files["/app/app.js"] = "app.js v2"; // the site is updated while the phone is online
  assertEqual(await worker.ask("https://example.test/app/app.js?v=222"), "app.js v2");
  worker.online.on = false;
  assertEqual(await worker.ask("https://example.test/app/app.js?v=222"), "app.js v2", "offline, same address:");
  assertEqual(await worker.ask("https://example.test/app/app.js?v=999"), "app.js v2", "offline, a different ?v= code:");
  assertEqual(await worker.ask("https://example.test/app/app.js"), "app.js v2", "offline, no ?v= code:");
});

test("offline, opening the app falls back to the saved home page, but an unsaved file is an error", async () => {
  const worker = await startWorker();
  worker.online.on = false;
  assertEqual(await worker.ask("https://example.test/app/", { mode: "navigate" }), "./ v1");
  assertEqual(await worker.ask("https://example.test/app/whatever", { mode: "navigate" }), "./ v1");
  let failed = false;
  try {
    await worker.ask("https://example.test/app/never-saved.js");
  } catch (error) {
    failed = true;
  }
  assertEqual(failed, true, "an unsaved file should fail, not be invented:");
});

test("the worker leaves other websites and non-GET requests to the browser", async () => {
  const worker = await startWorker();
  assertEqual(await worker.ask("https://www.youtube.com/watch?v=abc"), null);
  assertEqual(await worker.ask("https://example.test/app/app.js", { method: "POST" }), null);
});

// ---------- Screens ----------
// These open the real app in a hidden frame and click through it. The app is given its own storage
// name (see STORAGE_KEY in app.js), so the tests never touch real workouts.

let screenRuns = 0; // each screen test gets its own storage name, so tests running together cannot clash
const TAB_NAMES = ["log", "routines", "history", "progress", "plan", "weight", "meals"];

// Throwaway data with something on every screen: sets, bodyweights, a routine with targets, a note,
// two waist measurements, and a comparison group chosen.
function screenTestData() {
  const todayString = Logic.toDateString(new Date());
  const sample = Logic.sampleData(todayString);
  return {
    entries: sample.entries,
    bodyweights: sample.bodyweights,
    routines: [{ id: "r1", name: "Push", exercises: ["Bench Press", "Overhead Press"], targets: { "Bench Press": { sets: 3, reps: 8 } } }],
    notes: { [todayString]: "Felt strong" },
    measurements: [
      { date: "2026-09-01", name: "Waist", cm: 82 },
      { date: "2026-10-01", name: "Waist", cm: 80 },
    ],
    sex: "male",
    diet: { age: 30, heightCm: 178, activity: "active", goal: "bulk", pace: 1, adjust: 0 },
    language: "en",
  };
}

// Loads the app in a hidden frame on throwaway data. Resolves with the frame, its document, and a list
// that fills with any errors the app raises afterwards.
function openApp({ brandNew = false, data = null, today = false } = {}) {
  const storage = `screen-test-${(screenRuns += 1)}`;
  if (!brandNew) localStorage.setItem(storage, JSON.stringify(data || screenTestData()));
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.style.cssText = "position: absolute; left: -9999px; width: 375px; height: 812px; border: 0;";
    frame.src = `index.html?storage=${storage}`;
    frame.addEventListener("load", () => {
      const errors = [];
      frame.contentWindow.addEventListener("error", (event) => errors.push(event.message));
      frame.contentWindow.addEventListener("unhandledrejection", (event) => errors.push(String(event.reason)));
      // The app opens on Today; most tests are about the Log tab, so they start there.
      if (!today) frame.contentWindow.showTab("log");
      resolve({ frame, storage, doc: frame.contentDocument, win: frame.contentWindow, errors });
    });
    document.body.append(frame);
  });
}

function closeApp(app) {
  app.frame.remove();
  localStorage.removeItem(app.storage);
  localStorage.removeItem(`${app.storage}-focus`);
}

function showTab(app, name) {
  app.doc.getElementById(`nav-${name}`).click();
  return app.doc.getElementById(`tab-${name}`);
}

test("every tab draws its screen, with no errors", async () => {
  const app = await openApp();
  try {
    const expected = {
      log: ["#log-form", "#today-list", "#routine-select", "#workout-note", "#log-home .dash-card"],
      routines: ["#routine-list .dash-card", "#routine-form", "#my-exercises"],
      history: ["#calendar-grid .day-cell", "#history .day", "#backup-download", "#history-home .dash-card"],
      progress: ["#plateau-cards", "#exercise-chart svg", "#strength-results .strength-card", "#bodyweight-chart svg", "#measure-chart svg"],
      plan: ["#plan-sex", "#plan-result .plan-card"],
      weight: ["#diet-weight-chart svg", "#diet-check"],
      meals: ["#meal-form", "#meal-day-total", "#meal-list"],
    };
    for (const name of TAB_NAMES) {
      const tab = showTab(app, name);
      if (tab.classList.contains("hidden")) throw new Error(`the ${name} tab did not open`);
      if (tab.innerText.trim().length < 50) throw new Error(`the ${name} tab is almost empty`);
      if (name === "progress") {
        // The measurement chart shows one body part at a time; the test data has a waist.
        const picker = app.doc.getElementById("measure-name");
        picker.value = "Waist";
        picker.dispatchEvent(new Event("change", { bubbles: true }));
      }
      for (const selector of expected[name]) {
        if (!tab.querySelector(selector)) throw new Error(`the ${name} tab is missing ${selector}`);
      }
    }
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the Log tab shows the date, exercise, weight, reps and Add set on the first screen", async () => {
  const app = await openApp();
  try {
    // Choosing an exercise with history brings up the tips row and the suggestion, the tallest case.
    const exercise = app.doc.getElementById("exercise");
    exercise.value = "Bench Press";
    exercise.dispatchEvent(new Event("input", { bubbles: true }));
    const tabBarTop = app.doc.querySelector(".tabbar").getBoundingClientRect().top;
    for (const selector of ["#date", "#exercise", "#weight", "#reps", "#log-form button.primary"]) {
      const box = app.doc.querySelector(selector).getBoundingClientRect();
      if (box.top < 0 || box.bottom > tabBarTop) {
        throw new Error(`${selector} ends at ${Math.round(box.bottom)}px but the first screen ends at ${Math.round(tabBarTop)}px`);
      }
    }
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("History is short: the recent days as one line per exercise, the older days folded away", async () => {
  const app = await openApp();
  try {
    const tab = showTab(app, "history");
    const days = tab.querySelectorAll("#history > .day");
    const fold = tab.querySelector("#history > details.older-days");
    if (days.length !== 7) throw new Error(`expected 7 recent days, found ${days.length}`);
    if (!fold || fold.open || fold.querySelectorAll(".day").length === 0) throw new Error("the older days should be folded away, with days inside");
    const line = tab.querySelector("#history .exercise-line");
    if (line.open) throw new Error("an exercise line should start closed");
    if (!/\d+×\d+/.test(line.querySelector(".exercise-sets").textContent)) throw new Error("the line should summarise its sets, like 145×8");
    const screens = app.doc.documentElement.scrollHeight / 812;
    if (screens > 4) throw new Error(`History is ${screens.toFixed(1)} screens tall; it used to be about 8`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("tapping an exercise line opens its sets, and editing a set keeps that line open", async () => {
  const app = await openApp();
  try {
    const tab = showTab(app, "history");
    const line = tab.querySelector("#history .exercise-line");
    line.querySelector("summary").click();
    await new Promise((resolve) => setTimeout(resolve, 0)); // the page notes the line is open
    if (!line.open || line.querySelectorAll(".entry").length === 0) throw new Error("tapping the line should open its sets");
    line.querySelector(".entry button.link").click(); // Edit on the first set
    const reopened = tab.querySelector("#history .exercise-line");
    if (!reopened.open || !reopened.querySelector(".entry.editing form")) throw new Error("the set being edited should stay on screen");
  } finally {
    closeApp(app);
  }
});

test("the calendar's jump opens the folded older days to reach a day", async () => {
  const app = await openApp();
  try {
    const tab = showTab(app, "history");
    const fold = tab.querySelector("details.older-days");
    const oldest = [...fold.querySelectorAll(".day")].pop();
    app.win.showHistoryDay(oldest.id.replace("day-", ""));
    if (!fold.open) throw new Error("the older days should have opened");
  } finally {
    closeApp(app);
  }
});

test("Weekly volume shows a row per trained muscle group with a bar for each of the last 8 weeks", async () => {
  const app = await openApp();
  try {
    const tab = showTab(app, "progress");
    const rows = [...tab.querySelectorAll("#volume-groups .volume-row")];
    if (rows.length === 0) throw new Error("no muscle group rows in Weekly volume");
    for (const row of rows) {
      if (row.querySelectorAll(".volume-bar").length !== 8) throw new Error("each row needs 8 weekly bars");
      if (row.querySelectorAll(".volume-bar.current").length !== 1) throw new Error("only the newest bar is highlighted");
    }
    if (!/this week/i.test(rows[0].querySelector(".volume-head").textContent)) throw new Error("the row should say how many sets this week");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("Personal records lists each lifted exercise with its heaviest weight and date, newest first", async () => {
  const app = await openApp();
  try {
    const tab = showTab(app, "progress");
    const rows = [...tab.querySelectorAll("#records-list .record-row")];
    if (rows.length === 0) throw new Error("no rows in Personal records");
    if (!rows.every((row) => /\d.*×.*\d/.test(row.textContent))) throw new Error("each record should show weight × reps and a date");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("Progress opens as a dashboard: plateau check, exercise chart and cards that each open a panel with a Back link", async () => {
  const app = await openApp();
  try {
    const tab = showTab(app, "progress");
    const cards = [...tab.querySelectorAll(".dash-card")];
    if (cards.length !== 8) throw new Error(`expected 8 dashboard cards, found ${cards.length}`);
    if ([...tab.querySelectorAll(".detail-panel")].some((panel) => panel.getClientRects().length > 0)) throw new Error("no panel should show until its card is tapped");
    const stat = (name) => app.doc.getElementById(`dash-stat-${name}`).textContent;
    if (!/lb/.test(stat("body"))) throw new Error(`the Bodyweight card should show the latest weight, but reads "${stat("body")}"`);
    // The card shows the groups that were under the band last week, or else this week's sets.
    if (!/this week|last week/i.test(stat("volume"))) throw new Error(`the Weekly volume card should show the groups under the band or this week's sets, but reads "${stat("volume")}"`);
    const chart = tab.querySelector("#exercise-chart svg").getBoundingClientRect();
    if (chart.bottom > 812 * 1.5) throw new Error(`the exercise chart ends ${Math.round(chart.bottom)}px down; it should be near the top`);
    const screens = app.doc.documentElement.scrollHeight / 812;
    // 2.4 rather than 2.2 since the app moved to one evenly spaced font, which wraps long lines a little sooner;
    // 2.7 since the Monthly recap added a seventh card.
    if (screens > 2.7) throw new Error(`Progress is ${screens.toFixed(1)} screens tall; it used to be about 3.3`);
    // Tapping Bodyweight shows its form and chart in place of the dashboard, and Back returns.
    cards.find((card) => card.dataset.panel === "body").click();
    const panel = app.doc.getElementById("panel-body");
    if (panel.querySelector("#bodyweight").getBoundingClientRect().width === 0) throw new Error("tapping Bodyweight should open its form");
    if (app.doc.getElementById("progress-home").getClientRects().length > 0) throw new Error("the dashboard should hide while a panel is open");
    panel.querySelector(".panel-back").click();
    if (panel.getClientRects().length > 0 || app.doc.getElementById("progress-home").getClientRects().length === 0) throw new Error("Back should return to the dashboard");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("every tap-to-open heading shows an arrow that flips when it opens", async () => {
  const app = await openApp();
  try {
    const style = (summary) => app.win.getComputedStyle(summary, "::after");
    const exercise = app.doc.getElementById("exercise");
    exercise.value = "Bench Press"; // shows the tips row and the suggestion on the Log tab
    exercise.dispatchEvent(new Event("input", { bubbles: true }));
    let checked = 0;
    for (const name of TAB_NAMES) {
      const tab = showTab(app, name);
      // Only headings that are on screen can be measured (a hidden one has no drawn arrow).
      for (const summary of [...tab.querySelectorAll("details > summary")].filter((node) => node.getClientRects().length > 0)) {
        const arrow = style(summary);
        // The arrow is a drawn corner (two borders), turned to point down while the heading is closed.
        if (arrow.content === "none" || !(parseFloat(arrow.borderRightWidth) > 0) || arrow.transform === "none") {
          throw new Error(`"${summary.textContent.trim().slice(0, 30)}" on the ${name} tab has no arrow`);
        }
        checked += 1;
      }
    }
    if (checked < 12) throw new Error(`expected many tap-to-open headings, checked only ${checked}`);
    // Turn the animation off in this hidden copy, so the arrow's final position can be read at once.
    const noAnimation = app.doc.createElement("style");
    noAnimation.textContent = "summary::after { transition: none !important; }";
    app.doc.head.append(noAnimation);
    const fold = showTab(app, "progress").querySelector("details > summary");
    const closedArrow = style(fold).transform;
    fold.parentNode.open = true;
    if (style(fold).transform === closedArrow) throw new Error("the arrow should flip when the heading opens");
  } finally {
    closeApp(app);
  }
});

test("the stylesheet respects Reduce Motion, and every animation it uses is defined", async () => {
  const css = await (await fetch("style.css", { cache: "no-store" })).text();
  const reduce = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*$/);
  if (!reduce) throw new Error("style.css has no Reduce Motion rule");
  for (const needed of ["animation-duration: 0.001ms !important", "transition-duration: 0.001ms !important"]) {
    if (!reduce[0].includes(needed)) throw new Error(`the Reduce Motion rule is missing: ${needed}`);
  }
  const used = new Set([...css.matchAll(/animation:\s*([a-z][\w-]*)/g)].map((match) => match[1]));
  const defined = new Set([...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((match) => match[1]));
  const undefinedNames = [...used].filter((name) => !defined.has(name));
  if (used.size < 7) throw new Error(`expected the new animations, found ${used.size}`);
  if (undefinedNames.length) throw new Error(`animations without keyframes: ${undefinedNames.join(", ")}`);
});

test("a tab fades in, a chart line draws in, and an opened section eases open", async () => {
  const app = await openApp();
  try {
    const animationOf = (node) => app.win.getComputedStyle(node).animationName;
    const progress = showTab(app, "progress");
    assertEqual(animationOf(progress), "tab-in");
    const line = progress.querySelector("#exercise-chart path.line");
    if (!line) throw new Error("the exercise chart should have a line");
    const ticker = progress.querySelector("#record-ticker");
    if (ticker.classList.contains("hidden")) throw new Error("the record ticker should show once there are records");
    const [first, copy] = ticker.querySelectorAll(".marquee-list");
    assertEqual(copy.textContent, first.textContent);
    assertEqual(copy.getAttribute("aria-hidden"), "true");
    assertEqual(animationOf(ticker.querySelector(".marquee-track")), "marquee");
    const cells = progress.querySelectorAll("#exercise-chart .pixel-veil rect");
    if (cells.length < 100) throw new Error(`the chart should appear through a pixel veil, found ${cells.length} squares`);
    assertEqual(animationOf(cells[0]), "pixel-reveal");
    if (!app.doc.documentElement.classList.contains("has-dither")) throw new Error("the dither pattern should be drawn when the app starts");
    assertEqual(app.win.getComputedStyle(progress.querySelector("#exercise-chart"), "::after").animationName, "dither-drift");
    const splash = app.doc.getElementById("splash");
    if (splash) assertEqual(animationOf(splash), "splash-out");
    assertEqual(animationOf(app.doc.querySelector(".brand")), "disco-shine");
    assertEqual(animationOf(app.doc.querySelector(".flow-line")), "flow-down");
    const plate = app.doc.querySelector(".tour-flow .tour-plate");
    if (!plate || !app.win.getComputedStyle(plate).shapeOutside.startsWith("circle")) throw new Error("the walkthrough text should wrap around a round plate");
    assertEqual(app.win.getComputedStyle(plate).animationName, "plate-drift, plate-turn");
    const lifter = app.doc.querySelector(".rest-main .ascii-frames");
    if (!lifter) throw new Error("the rest timer should have the ASCII lifter");
    assertEqual(lifter.textContent.split("\n").length, 16);
    assertEqual(animationOf(lifter), "ascii-play");
    assertEqual(app.doc.querySelectorAll(".flow .flow-box").length, 4);
    const fold = progress.querySelector("details");
    fold.open = true;
    assertEqual(animationOf(fold.querySelector(":scope > :not(summary)")), "fold-in");
  } finally {
    closeApp(app);
  }
});

test("a set that was just added flashes, and its routine chip pulses", async () => {
  const app = await openApp();
  try {
    const routine = app.doc.getElementById("routine-select");
    routine.value = "r1";
    routine.dispatchEvent(new Event("change", { bubbles: true }));
    app.doc.querySelector("#routine-checklist .chip").click(); // Bench Press
    app.doc.getElementById("weight").value = "100";
    app.doc.getElementById("reps").value = "8";
    app.doc.getElementById("log-form").requestSubmit();
    const added = app.doc.querySelectorAll("#today-list .entry.just-added");
    if (added.length !== 1) throw new Error(`expected 1 new set to flash, found ${added.length}`);
    assertEqual(app.win.getComputedStyle(added[0]).animationName, "row-in");
    const pulsing = app.doc.querySelectorAll("#routine-checklist .chip.pulse");
    if (pulsing.length !== 1) throw new Error(`expected 1 chip to pulse, found ${pulsing.length}`);
    assertEqual(app.win.getComputedStyle(pulsing[0]).animationName, "pulse");
    // Today's workout is under way, so its heading gets the pulsing live dot.
    const live = app.doc.getElementById("today-live");
    if (live.classList.contains("hidden")) throw new Error("the live dot should show once a set is logged today");
    assertEqual(app.win.getComputedStyle(live, "::after").animationName, "live-pulse");
    // Drawing the list again later (a tab change, say) must not replay the flash.
    showTab(app, "history");
    showTab(app, "log");
    assertEqual(app.doc.querySelectorAll("#today-list .entry.just-added").length, 0);
  } finally {
    closeApp(app);
  }
});

// Logs a set through the real form of an open copy of the app.
function logSetInApp(app, exercise, weight, reps) {
  const exerciseBox = app.doc.getElementById("exercise");
  exerciseBox.value = exercise;
  exerciseBox.dispatchEvent(new Event("input", { bubbles: true }));
  app.doc.getElementById("weight").value = String(weight);
  app.doc.getElementById("reps").value = String(reps);
  app.doc.getElementById("log-form").requestSubmit();
}

test("sample data lives in the settings gear: always offered, adds workouts, routines and meals once, and removes only itself", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    app.win.confirm = () => true;
    // Start from an app with one real set, so the sample has something of Isaac's to leave alone.
    app.win.eval(
      'state.entries = [{ id: "mine-1", date: today(), exercise: "Bench Press", weight: 100, reps: 5 }]; state.bodyweights = []; state.routines = []; state.meals = []; renderToday();',
    );
    showTab(app, "log");
    if (doc.getElementById("log-sample") || doc.getElementById("load-sample-log")) throw new Error("the Log tab should no longer carry the sample data card");
    showTab(app, "history");
    if (doc.getElementById("load-sample")) throw new Error("the History tab should no longer carry a sample data button");
    doc.getElementById("display-toggle").click();
    const load = doc.getElementById("sample-load");
    if (!load || !isShown(load)) throw new Error("the settings gear should offer sample data even though a set is already logged");
    if (isShown(doc.getElementById("sample-remove"))) throw new Error("Remove sample data should be hidden until sample data is loaded");

    load.click();
    let data = savedData(app);
    const exercises = new Set(data.entries.filter((entry) => entry.id.startsWith("sample-")).map((entry) => entry.exercise));
    if (exercises.size < 8) throw new Error(`the sample should use a variety of exercises, but only has ${[...exercises]}`);
    if (data.routines.length < 3) throw new Error(`the sample should include routines, but has ${data.routines.length}`);
    if (data.meals.length < 2) throw new Error(`the sample should include meals, but has ${data.meals.length}`);
    if (!data.entries.some((entry) => entry.id === "mine-1")) throw new Error("loading the sample should keep the real set");

    const counts = () => [savedData(app).entries.length, savedData(app).routines.length, savedData(app).meals.length, savedData(app).bodyweights.length];
    const loaded = counts();
    load.click();
    assertEqual(counts(), loaded, "loading twice should not duplicate the sample:");
    if (!isShown(doc.getElementById("sample-remove"))) throw new Error("Remove sample data should show once the sample is loaded");

    doc.getElementById("sample-remove").click();
    data = savedData(app);
    assertEqual(data.entries.map((entry) => entry.id), ["mine-1"], "only the real set should remain:");
    assertEqual([data.routines.length, data.meals.length, data.bodyweights.length], [0, 0, 0], "routines, meals and bodyweights from the sample should be gone:");
    if (isShown(doc.getElementById("sample-remove"))) throw new Error("Remove sample data should hide again after removing");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the rest timer is one slim row, with Adjust hiding the time buttons, and Skip ends it", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    logSetInApp(app, "Bench Press", 135, 8);
    const banner = doc.getElementById("rest-banner");
    if (banner.classList.contains("hidden")) throw new Error("logging a set should start the rest timer");
    const height = banner.getBoundingClientRect().height;
    if (height > 90) throw new Error(`the rest row is ${Math.round(height)}px tall; it should be one slim row (it used to be about 250px)`);
    // The form's main controls stay on the first screen while the timer runs.
    const tabBarTop = doc.querySelector(".tabbar").getBoundingClientRect().top;
    const addSet = doc.querySelector("#log-form button.primary").getBoundingClientRect();
    if (addSet.bottom > tabBarTop) throw new Error(`Add set ends at ${Math.round(addSet.bottom)}px, below the first screen (${Math.round(tabBarTop)}px)`);
    const adjust = doc.getElementById("rest-adjust");
    const toggle = doc.getElementById("rest-adjust-toggle");
    if (!adjust.classList.contains("hidden")) throw new Error("the time buttons should start tucked away");
    const clock = () => doc.getElementById("rest-clock").textContent;
    const before = clock();
    toggle.click();
    if (adjust.classList.contains("hidden") || toggle.getAttribute("aria-expanded") !== "true") throw new Error("Adjust should show the time buttons");
    adjust.querySelector('button[data-delta="15"]').click();
    if (clock() === before) throw new Error(`+15s should change the clock, which still reads ${before}`);
    toggle.click();
    if (!adjust.classList.contains("hidden")) throw new Error("tapping Adjust again should tuck the buttons away");
    doc.getElementById("rest-skip").click();
    if (!banner.classList.contains("hidden")) throw new Error("Skip should end the rest row");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("Repeat adds another set that copies the last one and is saved like any other set", async () => {
  const app = await openApp();
  try {
    app.win.Date.now = () => 1000; // every set is saved in the "same millisecond"; ids must still differ
    logSetInApp(app, "Bench Press", 100, 8);
    const button = app.doc.querySelector("#today-list .repeat-set");
    if (!button || !button.textContent.includes("100 lb × 8 reps")) throw new Error(`the Repeat button should name the set it will add, but reads "${button && button.textContent}"`);
    button.click();
    assertEqual(app.doc.querySelectorAll("#today-list .entry").length, 2);
    const saved = JSON.parse(localStorage.getItem(app.storage)).entries.filter((entry) => entry.exercise === "Bench Press" && entry.weight === 100);
    assertEqual(saved.map((entry) => entry.reps), [8, 8]);
    assertEqual(saved[0].date, saved[1].date);
    if (saved[0].id === saved[1].id) throw new Error("two sets saved together must not share an id");
    if (app.doc.getElementById("rest-banner").classList.contains("hidden")) throw new Error("repeating a set should start the rest timer");
    if (!app.doc.getElementById("toast").textContent.includes("set 2")) throw new Error(`expected the Saved message for set 2, saw "${app.doc.getElementById("toast").textContent}"`);
    assertEqual(app.doc.querySelectorAll("#today-list .entry.just-added").length, 1);
    if (!app.doc.querySelector("#today-list .repeat-set").textContent.includes("100 lb × 8 reps")) throw new Error("the button should still offer the same set");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("Repeat adds the set to the day shown, and copies the most recent set of that exercise", async () => {
  const app = await openApp();
  try {
    const date = app.doc.getElementById("date");
    // A day long before the sample data (which is dated back from today), so nothing else is logged on it.
    date.value = "2020-01-02";
    date.dispatchEvent(new Event("change", { bubbles: true }));
    logSetInApp(app, "Squat", 200, 5);
    logSetInApp(app, "Squat", 210, 4);
    app.doc.querySelector("#today-list .repeat-set").click();
    const onThatDay = JSON.parse(localStorage.getItem(app.storage)).entries.filter((entry) => entry.date === "2020-01-02" && entry.exercise === "Squat");
    assertEqual(onThatDay.map((entry) => `${entry.weight}x${entry.reps}`), ["200x5", "210x4", "210x4"]);
  } finally {
    closeApp(app);
  }
});

// ---------- Everyday use, as a person would do it ----------

// Helpers for the tests below. They use a day long before the sample data (which is dated back from today),
// so the only sets on it are the ones the test logs itself.
const QUIET_DAY = "2020-03-04";
const fireEvent = (node, type) => node.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
const savedData = (app) => JSON.parse(app.win.localStorage.getItem(app.storage));
const setsOnQuietDay = (app) => savedData(app).entries.filter((entry) => entry.date === QUIET_DAY);

function chooseFreeWorkout(app) {
  const select = app.doc.getElementById("routine-select");
  select.value = "__free__";
  fireEvent(select, "change");
}

function chooseDay(app, date) {
  const box = app.doc.getElementById("date");
  box.value = date;
  fireEvent(box, "change");
}

test("repeated sets in a row are grouped with a count, and a change of weight or reps starts a new group", () => {
  const sets = [
    { weight: 140, reps: 8 },
    { weight: 140, reps: 8 },
    { weight: 140, reps: 6 },
    { weight: 135, reps: 6 },
    { weight: 140, reps: 8 },
  ];
  assertEqual(
    Logic.groupRepeatedSets(sets),
    [
      { weight: 140, reps: 8, count: 2 },
      { weight: 140, reps: 6, count: 1 },
      { weight: 135, reps: 6, count: 1 },
      { weight: 140, reps: 8, count: 1 },
    ],
    "groups:"
  );
  assertEqual(Logic.groupRepeatedSets([]), [], "no sets:");
});

test("choosing an exercise shows the sets from last time in plain sight, and nothing for a first try", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const lastTime = () => doc.getElementById("last-time");
    // Days well before anything the sample data can reach.
    chooseDay(app, "2020-01-02");
    logSetInApp(app, "Bicep Curl", 30, 10);
    logSetInApp(app, "Bicep Curl", 30, 8);
    logSetInApp(app, "Bicep Curl", 30, 8);
    chooseDay(app, "2020-01-09");
    const exerciseBox = doc.getElementById("exercise");
    exerciseBox.value = "Bicep Curl";
    fireEvent(exerciseBox, "input");
    if (!isShown(lastTime())) throw new Error("the last-time line should show without opening anything");
    const text = lastTime().innerText;
    for (const expected of ["30×10", "30×8 (×2)", "lb"]) {
      if (!text.includes(expected)) throw new Error(`the last-time line should include "${expected}": "${text}"`);
    }
    if (doc.getElementById("suggestion-detail").textContent.includes("30×10")) throw new Error("the sets should not be repeated under Why?");
    // On the first day there is nothing before it, so no line.
    chooseDay(app, "2020-01-02");
    exerciseBox.value = "Bicep Curl";
    fireEvent(exerciseBox, "input");
    if (isShown(lastTime())) throw new Error(`no line on a first try, but it reads "${lastTime().innerText}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a focused workout steps through a routine one exercise at a time, logs sets with + and −, and ends on a summary", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    // A day with nothing logged, well before anything the sample data can reach.
    chooseDay(app, "2020-01-09");
    if (isShown(byId("focus-start"))) throw new Error("Start focused workout should wait until a routine or the free workout is chosen");
    byId("routine-select").value = "r1";
    fireEvent(byId("routine-select"), "change");
    assertEqual(byId("focus-start").innerText.trim(), "Start focused workout", "with a routine chosen:");
    byId("focus-start").click();
    if (!isShown(byId("focus"))) throw new Error("the focused screen should open");
    assertEqual(byId("focus-exercise").innerText.trim(), "Bench Press", "first exercise:");
    if (!byId("focus-position").innerText.includes("1") || !byId("focus-position").innerText.includes("2")) {
      throw new Error(`the position should read 1 of 2: "${byId("focus-position").innerText}"`);
    }
    if (!byId("focus-prev").disabled) throw new Error("Previous should be off on the first exercise");

    // Chest moves by 5 lb a step; reps by one.
    byId("focus-weight").value = "100";
    byId("focus-reps").value = "8";
    doc.querySelector('#focus [data-step="weight"][data-direction="1"]').click();
    doc.querySelector('#focus [data-step="reps"][data-direction="-1"]').click();
    assertEqual([byId("focus-weight").value, byId("focus-reps").value], ["105", "7"], "after + weight and − reps:");
    byId("focus-done").click();
    const saved = savedData(app).entries.filter((e) => e.date === "2020-01-09");
    assertEqual(saved.map((e) => [e.exercise, e.weight, e.reps]), [["Bench Press", 105, 7]], "the set is saved:");
    if (!byId("focus-sets").innerText.includes("1 of 3") || !byId("focus-sets").innerText.includes("105×7")) throw new Error(`the set should show: "${byId("focus-sets").innerText}"`);
    if (!isShown(byId("focus-rest"))) throw new Error("the rest timer should show in the focused screen");

    byId("focus-next").click();
    assertEqual(byId("focus-exercise").innerText.trim(), "Overhead Press", "second exercise:");
    assertEqual(byId("focus-next").innerText.trim(), "Finish", "the last exercise offers Finish:");
    byId("focus-next").click();
    const summary = byId("focus-summary").innerText;
    // The test data already has heavier Bench Press sets, so 105 lb is not a record.
    for (const expected of ["Workout done", "Sets: 1", "Volume: 735 lb", "New records: 0", "Bench Press: 105×7 lb"]) {
      if (!summary.includes(expected)) throw new Error(`the summary should include "${expected}": ${summary}`);
    }
    byId("focus-summary-close").click();
    if (isShown(byId("focus"))) throw new Error("Back to Log should close the focused screen");
    if (!byId("today-list").innerText.includes("Bench Press")) throw new Error("the set should be in the day's list");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a focused workout starts at the routine's first exercise not done yet, and fills in the last set done", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    chooseDay(app, "2020-01-09");
    // Bench Press has a target of 3 sets in this routine, so three sets finish it.
    for (let set = 0; set < 3; set += 1) logSetInApp(app, "Bench Press", 95, 10);
    byId("routine-select").value = "r1";
    fireEvent(byId("routine-select"), "change");
    byId("focus-start").click();
    assertEqual(byId("focus-exercise").innerText.trim(), "Overhead Press", "Bench Press is done, so it starts on:");
    byId("focus-prev").click();
    assertEqual([byId("focus-weight").value, byId("focus-reps").value], ["95", "10"], "Bench Press starts from today's last set:");
    byId("focus-exit").click();
    if (isShown(byId("focus"))) throw new Error("Exit should close the focused screen");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the focused workout summary can be shared as text, or copied when the phone has no share sheet", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const nav = app.win.navigator;
    chooseDay(app, "2020-01-09");
    byId("routine-select").value = "r1";
    fireEvent(byId("routine-select"), "change");
    byId("focus-start").click();
    byId("focus-weight").value = "100";
    byId("focus-reps").value = "8";
    byId("focus-done").click();
    byId("focus-next").click();
    byId("focus-next").click();
    if (!isShown(byId("focus-share"))) throw new Error("the summary should offer Share summary");

    const shared = [];
    Object.defineProperty(nav, "share", { configurable: true, value: async (data) => shared.push(data.text) });
    byId("focus-share").click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assertEqual(shared.length, 1, "shared once:");
    for (const expected of ["Push", "Sets: 1", "Volume: 800 lb", "Bench Press: 100×8 lb"]) {
      if (!shared[0].includes(expected)) throw new Error(`the shared text should include "${expected}": ${shared[0]}`);
    }

    // With no share sheet, the same text is copied and the app says so.
    Object.defineProperty(nav, "share", { configurable: true, value: undefined });
    const copied = [];
    Object.defineProperty(nav, "clipboard", { configurable: true, value: { writeText: async (text) => copied.push(text) } });
    byId("focus-share").click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assertEqual(copied, [shared[0]], "copied the same text:");
    if (!byId("toast").innerText.includes("copied")) throw new Error(`the app should say it copied: "${byId("toast").innerText}"`);

    // Backing out of the share sheet is not an error.
    Object.defineProperty(nav, "share", {
      configurable: true,
      value: async () => {
        throw new DOMException("cancelled", "AbortError");
      },
    });
    byId("toast").textContent = "";
    byId("focus-share").click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    if (byId("toast").innerText.includes("Could not")) throw new Error("cancelling the share sheet should not show an error");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a focused workout comes back after the app reloads: same exercise, same sets, rest timer still running, and the summary too", async () => {
  const app = await openApp();
  const frames = [];
  try {
    const byId = (doc, id) => doc.getElementById(id);
    const doc = app.doc;
    chooseDay(app, "2020-01-09");
    byId(doc, "routine-select").value = "r1";
    fireEvent(byId(doc, "routine-select"), "change");
    byId(doc, "focus-start").click();
    byId(doc, "focus-weight").value = "100";
    byId(doc, "focus-reps").value = "8";
    byId(doc, "focus-done").click();
    byId(doc, "focus-next").click();
    assertEqual(byId(doc, "focus-exercise").innerText.trim(), "Overhead Press", "before the reload:");

    // Reload: it opens on the same exercise, on the same day, with the rest timer still counting.
    let again = await reopenApp(app);
    frames.push(again);
    if (!isShown(byId(again.doc, "focus"))) throw new Error("the focused workout should reopen");
    assertEqual(byId(again.doc, "focus-exercise").innerText.trim(), "Overhead Press", "same exercise:");
    assertEqual(byId(again.doc, "date").value, "2020-01-09", "same day:");
    if (!isShown(byId(again.doc, "focus-rest"))) throw new Error("the rest timer should still be running");
    if (!/\d:\d\d/.test(byId(again.doc, "focus-rest-clock").innerText)) throw new Error("the rest timer should show a time");

    // The sets logged before the reload still count toward the summary.
    byId(again.doc, "focus-next").click();
    const summary = byId(again.doc, "focus-summary").innerText;
    for (const expected of ["Sets: 1", "Bench Press: 100×8 lb"]) {
      if (!summary.includes(expected)) throw new Error(`the summary should include "${expected}": ${summary}`);
    }

    // Reloading on the summary shows the same summary, with the same time.
    again = await reopenApp(app);
    frames.push(again);
    assertEqual(byId(again.doc, "focus-summary").innerText, summary, "the summary after another reload:");

    // Leaving clears it: the next reload opens the normal Log tab.
    byId(again.doc, "focus-summary-close").click();
    again = await reopenApp(app);
    frames.push(again);
    if (isShown(byId(again.doc, "focus"))) throw new Error("a finished workout should not come back");
  } finally {
    for (const frame of frames) frame.frame.remove();
    closeApp(app);
  }
});

test("an old, broken or orphaned focused workout record is ignored instead of reopening", async () => {
  const app = await openApp();
  const frames = [];
  try {
    const key = `${app.storage}-focus`;
    const record = (overrides) => ({ routineId: "r1", index: 0, startedAt: Date.now(), entryIds: [], records: 0, date: "2020-01-09", ...overrides });
    const cases = {
      "left behind 13 hours ago": JSON.stringify(record({ startedAt: Date.now() - 13 * 3600 * 1000 })),
      "for a routine that no longer exists": JSON.stringify(record({ routineId: "gone" })),
      "with a broken date": JSON.stringify(record({ date: "tomorrow" })),
      "that is not valid JSON": "{not json",
    };
    for (const [name, value] of Object.entries(cases)) {
      localStorage.setItem(key, value);
      const again = await reopenApp(app);
      frames.push(again);
      if (isShown(again.doc.getElementById("focus"))) throw new Error(`a record ${name} should not reopen the workout`);
      if (localStorage.getItem(key) !== null) throw new Error(`a record ${name} should be cleared`);
    }
    // A good record does reopen, and an index past the end of the routine stays inside it.
    localStorage.setItem(key, JSON.stringify(record({ index: 9 })));
    const again = await reopenApp(app);
    frames.push(again);
    assertEqual(again.doc.getElementById("focus-exercise").innerText.trim(), "Overhead Press", "an index past the end:");
  } finally {
    for (const frame of frames) frame.frame.remove();
    closeApp(app);
  }
});

test("a free workout picks exercises from a searchable list as it goes, can go back, and ends on the summary", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const choices = () => [...doc.querySelectorAll("#focus-pick-list button")].map((button) => button.innerText.split(" · ")[0]);
    const pick = (name) => [...doc.querySelectorAll("#focus-pick-list button")].find((button) => button.innerText.startsWith(name)).click();
    chooseDay(app, "2020-01-09");
    chooseFreeWorkout(app);
    assertEqual(byId("focus-start").innerText.trim(), "Start free workout", "the free workout's button:");
    byId("focus-start").click();
    if (!isShown(byId("focus-pick")) || isShown(byId("focus-step"))) throw new Error("a free workout should open on the list of exercises");
    assertEqual(byId("focus-position").innerText.trim(), "Free workout", "heading:");
    // The exercise done most recently comes first.
    if (choices().length < 10) throw new Error(`the list should hold every exercise, but has ${choices().length}`);
    // Exercises done on the same day are listed by name, so compare days rather than names.
    const entries = savedData(app).entries;
    const lastDay = (name) => entries.filter((entry) => entry.exercise === name).map((entry) => entry.date).sort().pop() || "";
    const newestDay = entries.map((entry) => entry.date).sort().pop();
    assertEqual(lastDay(choices()[0]), newestDay, "the first exercise was done on the newest day:");
    const days = choices().map(lastDay);
    assertEqual(days, [...days].sort().reverse(), "the list runs from recent to old:");

    // Typing narrows the list; nothing matching says so.
    const search = byId("focus-search");
    search.value = "squ";
    fireEvent(search, "input");
    assertEqual(choices(), ["Squat"], "search results:");
    search.value = "zzzz";
    fireEvent(search, "input");
    if (!byId("focus-pick-list").innerText.includes("No exercise matches")) throw new Error("an empty search should say so");
    search.value = "";
    fireEvent(search, "input");

    pick("Squat");
    assertEqual(byId("focus-exercise").innerText.trim(), "Squat", "picked:");
    assertEqual(byId("focus-position").innerText.trim(), "Free workout · 1 of 1", "position:");
    if (!isShown(byId("focus-finish"))) throw new Error("a free workout should offer Finish workout");
    if (isShown(byId("focus-swap"))) throw new Error("a free workout has no routine exercise to swap");
    assertEqual(byId("focus-next").innerText.trim(), "Add exercise", "on the last exercise Next adds another:");
    byId("focus-weight").value = "225";
    byId("focus-reps").value = "5";
    byId("focus-done").click();

    byId("focus-next").click();
    if (!isShown(byId("focus-pick"))) throw new Error("Add exercise should open the list");
    pick("Bench Press");
    assertEqual(byId("focus-position").innerText.trim(), "Free workout · 2 of 2", "second exercise:");
    byId("focus-prev").click();
    assertEqual(byId("focus-exercise").innerText.trim(), "Squat", "Previous goes back:");
    assertEqual(byId("focus-next").innerText.trim(), "Next", "not on the last exercise any more:");
    byId("focus-next").click();
    byId("focus-next").click();
    // Picking an exercise already in the workout goes back to it instead of adding it twice.
    pick("Squat");
    assertEqual(byId("focus-position").innerText.trim(), "Free workout · 1 of 2", "no duplicate:");

    // Cancel from the list returns to the exercise.
    byId("focus-prev").click();
    byId("focus-next").click();
    byId("focus-next").click();
    byId("focus-pick-cancel").click();
    if (!isShown(byId("focus-step"))) throw new Error("Cancel should go back to the exercise");

    byId("focus-finish").click();
    const summary = byId("focus-summary").innerText;
    for (const expected of ["Workout done", "Sets: 1", "Squat: 225×5 lb"]) {
      if (!summary.includes(expected)) throw new Error(`the summary should include "${expected}": ${summary}`);
    }
    byId("focus-summary-close").click();
    if (isShown(byId("focus"))) throw new Error("Back to Log should close the focused screen");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("cancelling the first list of a free workout leaves it, and a reload keeps a free workout's exercises", async () => {
  const app = await openApp();
  const frames = [];
  try {
    const byId = (doc, id) => doc.getElementById(id);
    const doc = app.doc;
    chooseDay(app, "2020-01-09");
    chooseFreeWorkout(app);
    byId(doc, "focus-start").click();
    // A reload on the empty list reopens the list.
    let again = await reopenApp(app);
    frames.push(again);
    if (!isShown(byId(again.doc, "focus-pick"))) throw new Error("a reload on the empty list should reopen it");
    byId(again.doc, "focus-pick-cancel").click();
    if (isShown(byId(again.doc, "focus"))) throw new Error("cancelling an empty free workout should leave it");

    byId(doc, "focus-pick-list").querySelector("button").click();
    const first = byId(doc, "focus-exercise").innerText.trim();
    byId(doc, "focus-weight").value = "100";
    byId(doc, "focus-reps").value = "8";
    byId(doc, "focus-done").click();
    again = await reopenApp(app);
    frames.push(again);
    if (!isShown(byId(again.doc, "focus-step"))) throw new Error("a reload should reopen the free workout");
    assertEqual(byId(again.doc, "focus-exercise").innerText.trim(), first, "same exercise after the reload:");
    assertEqual(byId(again.doc, "focus-position").innerText.trim(), "Free workout · 1 of 1", "position:");
    byId(again.doc, "focus-finish").click();
    if (!byId(again.doc, "focus-summary").innerText.includes("Sets: 1")) throw new Error("the set logged before the reload should count");
  } finally {
    for (const frame of frames) frame.frame.remove();
    closeApp(app);
  }
});

test("after a reload a routine workout shows its routine again, so its rep targets still apply", async () => {
  const app = await openApp();
  let again;
  try {
    const doc = app.doc;
    chooseDay(app, "2020-01-09");
    doc.getElementById("routine-select").value = "r1";
    fireEvent(doc.getElementById("routine-select"), "change");
    doc.getElementById("focus-start").click();
    again = await reopenApp(app);
    assertEqual(again.doc.getElementById("routine-select").value, "r1", "the routine is chosen again:");
  } finally {
    if (again) again.frame.remove();
    closeApp(app);
  }
});

test("a routine exercise can be swapped inside focused mode for today only, keeps its target, and can be put back", async () => {
  const app = await openApp();
  let again;
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const choices = () => [...doc.querySelectorAll("#focus-pick-list button")].map((button) => button.innerText);
    chooseDay(app, "2020-01-09");
    byId("routine-select").value = "r1";
    fireEvent(byId("routine-select"), "change");
    byId("focus-start").click();
    assertEqual(byId("focus-exercise").innerText.trim(), "Bench Press", "before the swap:");
    if (isShown(byId("focus-swapped"))) throw new Error("nothing is swapped yet");

    // Cancelling the list goes back to the same exercise.
    byId("focus-swap").click();
    if (!isShown(byId("focus-pick"))) throw new Error("Swap should open the list");
    if (!byId("focus-pick-heading").innerText.includes("Bench Press")) throw new Error("the heading should name the exercise being swapped");
    byId("focus-pick-cancel").click();
    if (!isShown(byId("focus-step")) || byId("focus-exercise").innerText.trim() !== "Bench Press") throw new Error("Cancel should go back to Bench Press");

    // The list leaves out the exercise itself and starts with the same muscle group (chest).
    byId("focus-swap").click();
    if (choices().some((text) => text.startsWith("Bench Press"))) throw new Error("the exercise being swapped should not be offered");
    if (!choices()[0].endsWith("Chest")) throw new Error(`the same muscle group should come first: ${choices().slice(0, 3)}`);
    [...doc.querySelectorAll("#focus-pick-list button")].find((button) => button.innerText.startsWith("Incline Dumbbell Press")).click();
    assertEqual(byId("focus-exercise").innerText.trim(), "Incline Dumbbell Press", "after the swap:");
    if (!byId("focus-swapped").innerText.includes("Bench Press")) throw new Error(`it should say what it replaced: "${byId("focus-swapped").innerText}"`);
    assertEqual(byId("focus-position").innerText.trim(), "Push · 1 of 2", "still one slot of the routine:");
    // The swapped-in exercise inherits Bench Press's target of 3 sets.
    if (!byId("focus-sets").innerText.includes("3")) throw new Error(`the target should carry over: "${byId("focus-sets").innerText}"`);
    assertEqual(Object.keys(savedData(app).routineSwaps["2020-01-09"].r1).length, 1, "the swap is saved for that day:");

    // A reload keeps the swap.
    again = await reopenApp(app);
    assertEqual(again.doc.getElementById("focus-exercise").innerText.trim(), "Incline Dumbbell Press", "after a reload:");

    // Put back.
    byId("focus-swap").click();
    if (!choices()[0].startsWith("Put Bench Press back")) throw new Error(`Put back should come first: ${choices()[0]}`);
    doc.querySelector("#focus-pick-list button").click();
    assertEqual(byId("focus-exercise").innerText.trim(), "Bench Press", "put back:");
    if (isShown(byId("focus-swapped"))) throw new Error("the swapped note should go away");
    assertEqual(savedData(app).routineSwaps, {}, "no swaps left:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    if (again) again.frame.remove();
    closeApp(app);
  }
});

function programTestData(program) {
  const data = screenTestData();
  data.routines.push({ id: "r2", name: "Legs", exercises: ["Squat"] });
  data.program = program;
  return data;
}

test("a program is built on the Routines tab, reordered and saved, and the Log tab then opens on the routine due next", async () => {
  const app = await openApp({ data: programTestData(null) });
  let again;
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    showTab(app, "routines");
    assertEqual(byId("dash-stat-program").innerText.trim(), "Not set up", "before:");
    doc.querySelector('#routines-home .dash-card[data-panel="program"]').click();
    if (!isShown(byId("panel-program"))) throw new Error("the Program card should open its panel");

    // Saving with nothing in it is refused with a message.
    fireEvent(byId("program-form"), "submit");
    if (!byId("program-error").innerText.trim()) throw new Error("an empty program should be refused");
    assertEqual(byId("program-save").innerText.trim(), "Start program", "first save button:");

    assertEqual(byId("program-deload").value, "4", "a new program starts with a lighter week every 4 weeks:");
    byId("program-deload").value = "6";
    byId("program-routine-select").value = "r1";
    byId("program-add").click();
    byId("program-routine-select").value = "r2";
    byId("program-add").click();
    const rows = () => [...doc.querySelectorAll("#program-draft li")].map((row) => row.innerText.split("\n")[0].trim());
    assertEqual(rows(), ["1. Push", "2. Legs"], "added in order:");
    // Move Legs up.
    doc.querySelectorAll("#program-draft li")[1].querySelector("button").click();
    assertEqual(rows(), ["1. Legs", "2. Push"], "after moving Legs up:");
    fireEvent(byId("program-form"), "submit");
    assertEqual(savedData(app).program, { routineIds: ["r2", "r1"], completed: 0, lastDate: "", deloadEvery: 6 }, "saved:");
    assertEqual(byId("dash-stat-program").innerText.trim(), "Week 1 · Legs", "the card:");
    if (!byId("program-status").innerText.includes("Week 1, day 1 of 2. Next: Legs")) throw new Error(`the panel status reads "${byId("program-status").innerText}"`);
    assertEqual(byId("program-save").innerText.trim(), "Save changes", "once saved:");

    // After a reload the Log tab has the next routine selected, and says where the program stands.
    again = await reopenApp(app);
    assertEqual(again.doc.getElementById("routine-select").value, "r2", "the routine due next is chosen:");
    if (!again.doc.getElementById("program-line").innerText.includes("week 1, day 1 of 2. Next: Legs")) throw new Error(`the Log line reads "${again.doc.getElementById("program-line").innerText}"`);
    const label = [...again.doc.querySelectorAll("#routine-select option")].find((option) => option.value === "r2").text;
    assertEqual(label, "Legs (next in program)", "the drop-down marks it:");
    if (!isShown(again.doc.getElementById("focus-start"))) throw new Error("the chosen routine should offer Start focused workout");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    if (again) again.frame.remove();
    closeApp(app);
  }
});

test("finishing the routine due next counts the workout, once a day, and the week moves on", async () => {
  const app = await openApp({ data: programTestData({ routineIds: ["r1", "r2"], completed: 0, lastDate: "" }) });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const line = () => byId("program-line").innerText;
    chooseDay(app, "2020-01-09");
    // Push is Bench Press (3 sets) and Overhead Press: not finished until all of it is done.
    logSetInApp(app, "Overhead Press", 60, 8);
    for (let set = 0; set < 2; set += 1) logSetInApp(app, "Bench Press", 100, 8);
    assertEqual(savedData(app).program.completed, 0, "two of three bench sets is not finished:");
    logSetInApp(app, "Bench Press", 100, 8);
    assertEqual(savedData(app).program, { routineIds: ["r1", "r2"], completed: 1, lastDate: "2020-01-09", deloadEvery: 0 }, "Push counted:");
    if (!line().includes("week 1, day 2 of 2. Next: Legs")) throw new Error(`the line reads "${line()}"`);
    if (!byId("toast").innerText.includes("Program workout done")) throw new Error(`the message reads "${byId("toast").innerText}"`);

    // A second workout the same day does not count.
    logSetInApp(app, "Squat", 200, 5);
    assertEqual(savedData(app).program.completed, 1, "one workout a day:");
    // The next day it does, and Legs finishes week 1.
    chooseDay(app, "2020-01-10");
    logSetInApp(app, "Squat", 200, 5);
    assertEqual(savedData(app).program.completed, 2, "Legs counted the next day:");
    if (!line().includes("week 2, day 1 of 2. Next: Push")) throw new Error(`the line reads "${line()}"`);

    // A set of an exercise outside the routine due next counts for nothing.
    chooseDay(app, "2020-01-11");
    logSetInApp(app, "Bicep Curl", 30, 10);
    assertEqual(savedData(app).program.completed, 2, "an exercise outside the routine:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a program can be restarted at week 1 or stopped, and deleting a routine takes it out of the program", async () => {
  const app = await openApp({ data: programTestData({ routineIds: ["r1", "r2"], completed: 5, lastDate: "2026-11-02" }) });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    app.win.confirm = () => true;
    showTab(app, "routines");
    assertEqual(byId("dash-stat-program").innerText.trim(), "Week 3 · Legs", "after five workouts:");
    doc.querySelector('#routines-home .dash-card[data-panel="program"]').click();
    byId("program-restart").click();
    assertEqual(savedData(app).program.completed, 0, "restarted:");
    assertEqual(byId("dash-stat-program").innerText.trim(), "Week 1 · Push", "back at week 1:");

    // Deleting Legs leaves a program of one routine.
    app.win.eval("deleteRoutine(state.routines.find((r) => r.id === 'r2'))");
    assertEqual(savedData(app).program.routineIds, ["r1"], "Legs is out of the program:");
    showTab(app, "routines");
    doc.querySelector('#routines-home .dash-card[data-panel="program"]').click();
    byId("program-stop").click();
    assertEqual(savedData(app).program, null, "stopped:");
    assertEqual(byId("dash-stat-program").innerText.trim(), "Not set up", "after stopping:");
    if (isShown(byId("program-line"))) throw new Error("the Log tab line should go away");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// A day some days ago. The deload tests count back from today, so the plateau check (a record within 21
// days) never calls Bench Press stalled and adds a deload of its own.
const daysAgo = (days) => Logic.toDateString(new Date(Date.now() - days * 86400000));

// A program of Push only (so each week is one workout), with Bench Press done three times at 100 lb eight
// days ago. Week 4 of an every-4-weeks program is then the deload week.
function deloadTestData(deloadEvery, completed) {
  const data = screenTestData();
  data.entries = [1, 2, 3].map((n) => ({ id: `old-${n}`, date: daysAgo(8), exercise: "Bench Press", weight: 100, reps: 8 }));
  data.program = { routineIds: ["r1"], completed, lastDate: "2026-11-02", deloadEvery };
  return data;
}

test("in a deload week the exercises of the program get lighter weights, those sets are marked, and the week after goes back", async () => {
  const app = await openApp({ data: deloadTestData(4, 3) });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const choose = (name) => {
      const box = byId("exercise");
      box.value = name;
      fireEvent(box, "input");
    };
    if (!byId("program-line").innerText.includes("Deload week")) throw new Error(`the Log line should say it is a deload week: "${byId("program-line").innerText}"`);

    // Week 4: Bench Press comes out about 10% under the 100 lb top weight, with the reason shown.
    chooseDay(app, daysAgo(5));
    choose("Bench Press");
    assertEqual(byId("suggestion-text").innerText.trim(), "Deload: 90 lb × 8 reps", "the suggestion:");
    if (!byId("suggestion-note").innerText.includes("Deload week")) throw new Error(`the note should explain: "${byId("suggestion-note").innerText}"`);
    if (!byId("suggestion-detail").textContent.includes("every 4 weeks")) throw new Error(`the reason reads "${byId("suggestion-detail").textContent}"`);
    if (!byId("last-time").innerText.includes("100×8")) throw new Error("Last time should show the real session");

    // An exercise outside the program is not lightened, and its set is not marked.
    choose("Squat");
    if (byId("suggestion-text").innerText.includes("Deload")) throw new Error("Squat is not in the program");

    logSetInApp(app, "Bench Press", 90, 8);
    logSetInApp(app, "Squat", 150, 5);
    const day = savedData(app).entries.filter((entry) => entry.date === daysAgo(5));
    assertEqual(day.map((entry) => [entry.exercise, entry.deload === true]), [["Bench Press", true], ["Squat", false]], "which sets are marked:");

    // The next day is still the deload week, and the lighter set does not pull the suggestion down.
    chooseDay(app, daysAgo(4));
    choose("Bench Press");
    assertEqual(byId("suggestion-text").innerText.trim(), "Deload: 90 lb × 8 reps", "still based on the 100 lb session:");
    // Finishing Push (Bench Press 3 sets and Overhead Press) ends the week.
    logSetInApp(app, "Overhead Press", 50, 8);
    for (let set = 0; set < 3; set += 1) logSetInApp(app, "Bench Press", 90, 8);
    assertEqual(savedData(app).program.completed, 4, "the workout counted:");
    if (byId("program-line").innerText.includes("Deload week")) throw new Error("week 5 is not a deload week");

    // Week 5 starts from the real 100 lb session, not the lighter one: 100 x 8 reached the goal, so 105.
    chooseDay(app, daysAgo(1));
    choose("Bench Press");
    assertEqual(byId("suggestion-text").innerText.trim(), "Suggested: 105 lb × 8 reps", "the week after:");
    if (!byId("last-time").innerText.includes("100×8")) throw new Error(`Last time should still show the real session: "${byId("last-time").innerText}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("with the lighter week set to never, week 4 is an ordinary week", async () => {
  const app = await openApp({ data: deloadTestData(0, 3) });
  try {
    const doc = app.doc;
    chooseDay(app, daysAgo(5));
    const box = doc.getElementById("exercise");
    box.value = "Bench Press";
    fireEvent(box, "input");
    assertEqual(doc.getElementById("suggestion-text").innerText.trim(), "Suggested: 105 lb × 8 reps", "no deload:");
    if (doc.getElementById("program-line").innerText.includes("Deload week")) throw new Error("no deload week was asked for");
    logSetInApp(app, "Bench Press", 105, 8);
    assertEqual(savedData(app).entries.some((entry) => entry.deload), false, "no set is marked:");
  } finally {
    closeApp(app);
  }
});

test("focused mode says it is a deload week and shows the lighter weight", async () => {
  const app = await openApp({ data: deloadTestData(4, 3) });
  try {
    const doc = app.doc;
    chooseDay(app, daysAgo(5));
    doc.getElementById("focus-start").click();
    assertEqual(doc.getElementById("focus-exercise").innerText.trim(), "Bench Press", "first exercise:");
    if (!doc.getElementById("focus-suggestion").innerText.includes("Deload: 90 lb")) throw new Error(`the suggestion reads "${doc.getElementById("focus-suggestion").innerText}"`);
    if (!isShown(doc.getElementById("focus-deload"))) throw new Error("focused mode should say it is a deload week");
    assertEqual(doc.getElementById("focus-weight").value, "90", "the weight starts at the lighter one:");
    doc.getElementById("focus-done").click();
    assertEqual(savedData(app).entries.filter((entry) => entry.deload).length, 1, "the set is marked:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a ready-made program adds its routines and starts it, asks before replacing a program, and never doubles the routines", async () => {
  const data = screenTestData();
  data.routines = [];
  data.program = null;
  const app = await openApp({ data });
  let again;
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    app.win.confirm = () => true;
    showTab(app, "routines");
    doc.querySelector('#routines-home .dash-card[data-panel="program"]').click();
    if (!byId("starter-programs").open) throw new Error("the ready-made programs should be open when there is no program yet");
    assertEqual(doc.querySelectorAll("#starter-list li").length, Object.keys(Logic.STARTER_PROGRAMS).length, "one entry for each starter:");
    if (!byId("starter-list").innerText.includes("Push / Pull / Legs")) throw new Error("the starter should be named");

    doc.querySelector("#starter-list button").click();
    const saved = savedData(app);
    assertEqual(saved.routines.map((routine) => routine.name), ["Starter Push", "Starter Pull", "Starter Legs"], "routines added:");
    assertEqual(saved.routines[0].exercises, ["Bench Press", "Overhead Press", "Incline Dumbbell Press", "Tricep Pushdown"], "Push:");
    assertEqual(saved.routines[0].targets["Bench Press"], { sets: 3, reps: 8 }, "Push's targets:");
    assertEqual(saved.program, { routineIds: saved.routines.map((routine) => routine.id), completed: 0, lastDate: "", deloadEvery: 4 }, "the program:");
    if (!byId("toast").innerText.includes("Starter Push")) throw new Error(`the message reads "${byId("toast").innerText}"`);
    assertEqual(byId("dash-stat-program").innerText.trim(), "Week 1 · Starter Push", "the card:");
    assertEqual(doc.querySelectorAll("#routine-list .dash-card").length, 3, "the routines are listed:");

    // With a program running, using it again asks first; saying no changes nothing.
    app.win.eval("state.program.completed = 2; saveState();");
    let asked = 0;
    app.win.confirm = () => (asked++, false);
    doc.querySelector("#starter-list button").click();
    assertEqual([asked, savedData(app).program.completed], [1, 2], "declined:");
    // Saying yes starts over, without a second copy of the routines.
    app.win.confirm = () => true;
    doc.querySelector("#starter-list button").click();
    assertEqual([savedData(app).routines.length, savedData(app).program.completed], [3, 0], "accepted:");

    // After a reload the Log tab opens on the first routine, which asks for sets of the empty bar.
    again = await reopenApp(app);
    assertEqual(again.doc.getElementById("routine-select").value, "starter-ppl-push", "the routine due next:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    if (again) again.frame.remove();
    closeApp(app);
  }
});

test("an exercise never logged before suggests the empty bar for a barbell lift, and going light for the rest", async () => {
  // The test data comes from the sample data, so take these two exercises' sets out of it.
  const data = screenTestData();
  data.entries = data.entries.filter((entry) => !["Barbell Row", "Lat Pulldown"].includes(entry.exercise));
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const choose = (name) => {
      const box = byId("exercise");
      box.value = name;
      fireEvent(box, "input");
    };
    choose("Barbell Row");
    assertEqual(byId("suggestion-text").innerText.trim(), "First time? Start with the empty bar: 45 lb × 8 reps", "a barbell lift:");
    if (!isShown(byId("use-suggestion"))) throw new Error("the empty bar should have a Use button");
    byId("use-suggestion").click();
    assertEqual([byId("weight").value, byId("reps").value], ["45", "8"], "Use fills in the bar:");

    choose("Lat Pulldown");
    assertEqual(byId("suggestion-text").innerText.trim(), "First time? Start with a weight you can lift 8 times easily.", "a machine:");
    if (isShown(byId("use-suggestion"))) throw new Error("there is no number to fill in for a machine");

    // Focused mode starts a barbell lift on the empty bar, in the unit shown.
    app.win.eval("setUnit('kg')");
    choose("Barbell Row");
    if (!byId("suggestion-text").innerText.includes("20 kg")) throw new Error(`in kilograms the bar is 20: "${byId("suggestion-text").innerText}"`);
    app.win.eval("setUnit('lb')");
    byId("routine-select").value = "__free__";
    fireEvent(byId("routine-select"), "change");
    byId("focus-start").click();
    [...doc.querySelectorAll("#focus-pick-list button")].find((button) => button.innerText.startsWith("Barbell Row")).click();
    assertEqual(byId("focus-weight").value, "45", "focused mode starts at the empty bar:");
    if (!byId("focus-suggestion").innerText.includes("empty bar")) throw new Error(`focused mode says "${byId("focus-suggestion").innerText}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// A number of sets of one exercise on one day, for the weekly volume tests.
function setsOn(date, exercise, count, tag) {
  return Array.from({ length: count }, (_, n) => ({ id: `${tag}-${n}`, date, exercise, weight: 100, reps: 8 }));
}

test("a muscle group that ended last week under the band is marked on the Weekly volume panel and counted on its card", async () => {
  const data = screenTestData();
  data.entries = [
    ...setsOn(daysAgo(7), "Bench Press", 12, "chest"),
    ...setsOn(daysAgo(14), "Squat", 8, "legs-old"),
    ...setsOn(daysAgo(7), "Squat", 4, "legs"),
    ...setsOn(daysAgo(140), "Lat Pulldown", 5, "back-long-ago"),
    ...setsOn(daysAgo(0), "Bicep Curl", 3, "arms-today"),
  ];
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    showTab(app, "progress");
    assertEqual(doc.getElementById("dash-stat-volume").innerText.trim(), "Groups under 10 sets last week: 1", "the card:");
    doc.querySelector('#progress-home .dash-card[data-panel="volume"]').click();
    const row = (group) => [...doc.querySelectorAll("#volume-groups .volume-row")].find((node) => node.querySelector("strong").innerText.trim() === group);
    const flag = (group) => row(group).querySelector(".volume-flag");
    if (!flag("Legs")) throw new Error("Legs ended last week on 4 sets and should be marked");
    assertEqual(flag("Legs").innerText.trim(), "Last week: 4 sets, under 10", "the mark:");
    // Chest hit 12; Arms was only trained this week; Back was last trained far outside the weeks shown.
    for (const group of ["Chest", "Arms", "Back"]) {
      if (row(group) && flag(group)) throw new Error(`${group} should not be marked`);
    }
    if (!isShown(doc.getElementById("volume-low-hint"))) throw new Error("the panel should explain the orange marks");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("with nothing under the band last week, or only this week's sets, nothing is marked and the card shows this week's sets", async () => {
  const data = screenTestData();
  data.entries = setsOn(daysAgo(0), "Bench Press", 3, "today");
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    showTab(app, "progress");
    if (!doc.getElementById("dash-stat-volume").innerText.includes("3 sets this week")) throw new Error(`the card reads "${doc.getElementById("dash-stat-volume").innerText}"`);
    doc.querySelector('#progress-home .dash-card[data-panel="volume"]').click();
    if (doc.querySelector("#volume-groups .volume-flag")) throw new Error("a first week should not be judged");
    if (isShown(doc.getElementById("volume-low-hint"))) throw new Error("no marks, so no explanation");
  } finally {
    closeApp(app);
  }
});

test("a weekly goal is set in the Workout settings, shows on the Workouts card as progress towards it, and can be removed", async () => {
  const data = screenTestData();
  data.entries = setsOn(daysAgo(0), "Bench Press", 3, "today");
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const card = () => [byId("stat-workouts").innerText.trim(), byId("stat-workouts-sub").innerText.trim(), byId("stat-streak-sub").innerText.trim()];
    if (!/^1$/.test(card()[0]) || !/last week/i.test(card()[1])) throw new Error(`with no goal the card reads ${card()}`);
    assertEqual(card()[2], "Weeks in a row with a workout", "the streak without a goal:");

    doc.querySelector('#log-home .dash-card[data-panel="workoutsettings"]').click();
    const select = byId("weekly-goal");
    assertEqual(select.value, "", "no goal to begin with:");
    assertEqual([...select.options].map((option) => option.text), ["No goal", "1", "2", "3", "4", "5", "6", "7"], "the choices:");
    select.value = "3";
    fireEvent(select, "change");
    assertEqual(savedData(app).weeklyGoal, 3, "saved:");
    assertEqual(card(), ["1/3", "2 to go", "Weeks in a row you hit your goal"], "the card with a goal of 3:");
    // On a phone the stat strip is not drawn, so a line under the Log heading says how the week is going.
    assertEqual(byId("goal-line").innerText.trim(), "Weekly goal: 1 of 3 this week", "the phone line:");
    if (!byId("toast").innerText.includes("3")) throw new Error(`the message reads "${byId("toast").innerText}"`);

    select.value = "1";
    fireEvent(select, "change");
    assertEqual(card().slice(0, 2), ["1/1", "Goal reached"], "a goal of 1 is already reached:");
    assertEqual(byId("goal-line").innerText.trim(), "Weekly goal: 1 of 1 this week ✓", "the phone line once reached:");
    // Still counted as a streak week, since today's workout reached the goal.
    assertEqual(byId("stat-streak").innerText.trim(), "1", "the streak:");

    select.value = "";
    fireEvent(select, "change");
    assertEqual(savedData(app).weeklyGoal, null, "removed:");
    if (isShown(byId("goal-line"))) throw new Error("with no goal there is nothing to say on the Log tab");
    if (!/^1$/.test(card()[0]) || !/last week/i.test(card()[1])) throw new Error(`after removing it the card reads ${card()}`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the set that reaches the weekly goal says so, once", async () => {
  const data = screenTestData();
  // Only a workout well before this week, so today is the week's first workout day.
  data.entries = setsOn(daysAgo(10), "Bench Press", 3, "old");
  data.weeklyGoal = 1;
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    logSetInApp(app, "Bench Press", 100, 8);
    if (!doc.getElementById("toast").innerText.includes("Weekly goal reached")) throw new Error(`the message reads "${doc.getElementById("toast").innerText}"`);
    assertEqual(doc.getElementById("stat-workouts").innerText.trim(), "1/1", "the card:");
    // A second set the same day does not announce it again.
    logSetInApp(app, "Bench Press", 100, 8);
    if (doc.getElementById("toast").innerText.includes("Weekly goal reached")) throw new Error("the goal was announced twice");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the monthly recap panel shows this month, steps back to last month, and can be shared", async () => {
  const now = new Date();
  const lastMonthDay = Logic.toDateString(new Date(now.getFullYear(), now.getMonth() - 1, 15));
  const data = screenTestData();
  data.entries = [...setsOn(lastMonthDay, "Bench Press", 2, "last"), ...setsOn(daysAgo(0), "Bench Press", 3, "now")];
  // Last month's sets at 100 lb, this month's at 110 lb.
  for (const entry of data.entries) entry.weight = entry.id.startsWith("last") ? 100 : 110;
  data.weeklyGoal = null;
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const monthName = (date) => new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(date);
    const lines = () => Object.fromEntries([...doc.querySelectorAll("#recap-list li")].map((li) => [li.querySelector("span").textContent, li.querySelector("strong").textContent]));
    showTab(app, "progress");
    assertEqual(byId("dash-stat-recap").innerText.trim(), "Workouts: 1", "the card:");
    doc.querySelector('#progress-home .dash-card[data-panel="recap"]').click();
    assertEqual(byId("recap-title").textContent, monthName(now), "starts on this month:");
    assertEqual(lines()["Workouts"], "1 (last month: 1)");
    assertEqual(lines()["Sets"], "3");
    assertEqual(lines()["New records"], "Bench Press 110 lb", "a new top weight over last month's 100:");
    assertEqual(lines()["Improved most"], "Bench Press +10% (100 to 110 lb)");
    assertEqual(lines()["Most trained"], "Chest (3 sets)");
    if (!byId("recap-next").disabled) throw new Error("there is no month after this one");
    if (byId("recap-prev").disabled) throw new Error("last month has a workout, so the back arrow should work");

    // Sharing sends the same lines under a heading.
    const shared = [];
    Object.defineProperty(app.win.navigator, "share", { configurable: true, value: async (payload) => shared.push(payload.text) });
    byId("recap-share").click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    if (!shared[0] || !shared[0].startsWith(`Recap: ${monthName(now)}`) || !shared[0].includes("Workouts: 1 (last month: 1)")) throw new Error(`the shared text reads "${shared[0]}"`);

    byId("recap-prev").click();
    assertEqual(byId("recap-title").textContent, monthName(new Date(now.getFullYear(), now.getMonth() - 1, 1)), "last month:");
    assertEqual([lines()["Workouts"], lines()["Sets"], lines()["New records"]], ["1 (last month: 0)", "2", "None"], "last month's numbers:");
    if (!byId("recap-prev").disabled) throw new Error("last month is the first month with a workout, so there is nothing before it");
    byId("recap-next").click();
    assertEqual(byId("recap-title").textContent, monthName(now), "forward again:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a month with no workouts says so instead of showing zeros, and has nothing to share", async () => {
  const data = screenTestData();
  data.entries = setsOn(Logic.toDateString(new Date(new Date().getFullYear(), new Date().getMonth() - 2, 10)), "Bench Press", 3, "old");
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    showTab(app, "progress");
    if (doc.getElementById("dash-stat-recap").innerText.trim() !== "") throw new Error("a month with no workouts should leave the card's line empty");
    doc.querySelector('#progress-home .dash-card[data-panel="recap"]').click();
    if (!isShown(doc.getElementById("recap-empty")) || !doc.getElementById("recap-empty").innerText.includes("No workouts logged in")) throw new Error("the empty month should say so");
    if (doc.querySelectorAll("#recap-list li").length) throw new Error("no lines should show for an empty month");
    if (isShown(doc.getElementById("recap-share"))) throw new Error("there is nothing to share");
  } finally {
    closeApp(app);
  }
});

test("each working set has Easy / Right / Hard buttons that rate it, press again to clear, and warm-ups have none", async () => {
  const data = screenTestData();
  data.entries = [
    ...setsOn(daysAgo(0), "Squat", 2, "work"),
    { id: "warm-1", date: daysAgo(0), exercise: "Squat", weight: 45, reps: 10, warmup: true },
  ];
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    const rows = () => [...doc.querySelectorAll("#today-list .entry")];
    const chipsIn = (row) => [...row.querySelectorAll(".feel-chip")];
    const workRows = () => rows().filter((row) => chipsIn(row).length > 0);
    assertEqual(workRows().length, 2, "the two working sets have chips, the warm-up does not:");
    const root = doc.documentElement;
    if (root.scrollWidth > root.clientWidth) throw new Error(`the Log tab runs ${root.scrollWidth - root.clientWidth}px wider than the screen`);
    assertEqual(chipsIn(workRows()[0]).map((chip) => chip.textContent), ["Easy", "Right", "Hard"], "the buttons:");
    if (chipsIn(workRows()[0]).some((chip) => chip.getAttribute("aria-pressed") !== "false")) throw new Error("nothing is rated yet");

    chipsIn(workRows()[1])[2].click();
    assertEqual(chipsIn(workRows()[1]).map((chip) => chip.getAttribute("aria-pressed")), ["false", "false", "true"], "Hard is pressed:");
    assertEqual(savedData(app).entries.find((entry) => entry.id === "work-1").feel, "hard", "saved on the second set:");
    assertEqual(savedData(app).entries.find((entry) => entry.id === "work-0").feel, undefined, "the first set is untouched:");
    chipsIn(workRows()[1])[0].click();
    assertEqual(savedData(app).entries.find((entry) => entry.id === "work-1").feel, "easy", "changed to Easy:");
    chipsIn(workRows()[1])[0].click();
    assertEqual("feel" in savedData(app).entries.find((entry) => entry.id === "work-1"), false, "pressing it again clears it:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the rating buttons never make a set row wider than the screen, even in the language with the longest labels", async () => {
  const data = screenTestData();
  data.language = "ru";
  data.entries = setsOn(daysAgo(0), "Squat", 2, "work");
  const app = await openApp({ data });
  try {
    const root = app.doc.documentElement;
    if (!app.doc.querySelector("#today-list .feel-chip")) throw new Error("the sets should have rating buttons");
    if (root.scrollWidth > root.clientWidth) throw new Error(`the Log tab runs ${root.scrollWidth - root.clientWidth}px wider than the screen`);
  } finally {
    closeApp(app);
  }
});

test("the next suggestion follows how the last session felt: hard holds, all easy goes up two jumps", async () => {
  const ratedSession = (feels) => feels.map((feel, n) => ({ id: `s${n}`, date: daysAgo(5), exercise: "Bench Press", weight: 140, reps: 8, ...(feel ? { feel } : {}) }));
  const cases = [
    [[null, null, null], "Suggested: 145 lb × 8 reps", "go up"],
    [["right", "hard", null], "Suggested: 140 lb × 8 reps", "felt hard"],
    [["easy", "easy", "easy"], "Suggested: 150 lb × 8 reps", "two jumps"],
  ];
  for (const [feels, expected, reason] of cases) {
    const data = screenTestData();
    data.entries = ratedSession(feels);
    const app = await openApp({ data });
    try {
      const doc = app.doc;
      const box = doc.getElementById("exercise");
      box.value = "Bench Press";
      fireEvent(box, "input");
      assertEqual(doc.getElementById("suggestion-text").innerText.trim(), expected, `${JSON.stringify(feels)}:`);
      if (!doc.getElementById("suggestion-detail").textContent.includes(reason)) throw new Error(`the reason for ${JSON.stringify(feels)} should mention "${reason}": "${doc.getElementById("suggestion-detail").textContent}"`);
    } finally {
      closeApp(app);
    }
  }
});

test("focused mode asks how the last set felt once a set is logged, and rates that set", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    chooseDay(app, "2020-01-09");
    byId("routine-select").value = "r1";
    fireEvent(byId("routine-select"), "change");
    byId("focus-start").click();
    if (isShown(byId("focus-feel"))) throw new Error("there is no set to rate before the first one");
    byId("focus-weight").value = "100";
    byId("focus-reps").value = "8";
    byId("focus-done").click();
    if (!isShown(byId("focus-feel"))) throw new Error("after a set the row should ask how it felt");
    assertEqual(byId("focus-feel-label").innerText.trim(), "How did that feel?", "the question:");
    const chips = () => [...doc.querySelectorAll("#focus-feel-chips .feel-chip")];
    assertEqual(chips().map((chip) => chip.textContent), ["Easy", "Right", "Hard"], "the buttons:");
    chips()[1].click();
    const saved = savedData(app).entries.filter((entry) => entry.date === "2020-01-09");
    assertEqual(saved.map((entry) => entry.feel), ["right"], "the set is rated:");
    assertEqual(chips().map((chip) => chip.getAttribute("aria-pressed")), ["false", "true", "false"], "Right is pressed:");
    // A second set starts unrated, and the row now rates that one.
    byId("focus-done").click();
    assertEqual(chips().map((chip) => chip.getAttribute("aria-pressed")), ["false", "false", "false"], "the new set is unrated:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the plateau history card and panel show each group's plateaus, the one going now, and what ended the earlier one", async () => {
  const data = screenTestData();
  const squat = (weight, ago, tag) => ({ id: `${tag}-${ago}`, date: daysAgo(ago), exercise: "Squat", weight, reps: 5 });
  data.entries = [
    ...[100, 95, 90, 85].map((ago) => squat(200, ago, "flat")),
    squat(205, 50, "record"),
    ...[45, 40, 35].map((ago) => squat(205, ago, "flat2")),
  ];
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    showTab(app, "progress");
    assertEqual(byId("dash-stat-plateaus").innerText.trim(), "Stalled now: Legs", "the card:");
    doc.querySelector('#progress-home .dash-card[data-panel="plateaus"]').click();
    const groups = [...doc.querySelectorAll("#plateau-history .plateau-group")];
    assertEqual(groups.length, 1, "one group:");
    if (!groups[0].innerText.includes("Legs") || !groups[0].innerText.includes("Plateaus: 2")) throw new Error(`the group reads "${groups[0].innerText}"`);
    const items = [...groups[0].querySelectorAll(".plateau-item")];
    assertEqual(items.length, 2, "two plateaus:");
    if (!items[0].classList.contains("ongoing") || !/still going/i.test(items[0].innerText)) throw new Error(`the first should be the one going now: "${items[0].innerText}"`);
    if (items[1].classList.contains("ongoing") || !items[1].innerText.includes("Ended by Squat 205 lb")) throw new Error(`the second should be finished: "${items[1].innerText}"`);
    if (!byId("plateau-history-hint").innerText.includes("3 workouts")) throw new Error("the hint should say how many workouts a plateau needs");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("with no plateaus the history says when one would appear, and the card's line stays empty", async () => {
  const data = screenTestData();
  data.entries = setsOn(daysAgo(2), "Bench Press", 3, "recent");
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    showTab(app, "progress");
    if (doc.getElementById("dash-stat-plateaus").innerText.trim() !== "") throw new Error("nothing to report on the card");
    doc.querySelector('#progress-home .dash-card[data-panel="plateaus"]').click();
    if (!doc.getElementById("plateau-history").innerText.includes("No plateaus yet")) throw new Error(`the panel reads "${doc.getElementById("plateau-history").innerText}"`);
  } finally {
    closeApp(app);
  }
});

test("the Meals tab compares eating on training days with rest days, with the day counts and the difference", async () => {
  const data = screenTestData();
  const meal = (ago, nutrients) => ateOn(daysAgo(ago), nutrients, `s${ago}`);
  data.entries = [1, 3, 5].map((ago) => workoutOn(daysAgo(ago)));
  data.meals = [
    meal(1, { carbs: 300, calories: 3000, protein: 160 }),
    meal(3, { carbs: 320, calories: 3200, protein: 180 }),
    meal(5, { carbs: 340, calories: 3400, protein: 200 }),
    meal(2, { carbs: 200, calories: 2400, protein: 120 }),
    meal(4, { carbs: 220, calories: 2600, protein: 140 }),
    meal(6, { carbs: 180, calories: 2200, protein: 100 }),
  ];
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    showTab(app, "meals");
    const table = doc.querySelector("#eating-compare .eating-table");
    if (!table) throw new Error("the comparison should be drawn");
    const cells = [...table.children].map((cell) => cell.innerText.replace(/\s+/g, " ").trim());
    // The header: a blank, Training days (3 days), Rest days (3 days), Difference.
    assertEqual(cells.slice(1, 4), ["Training days 3 days", "Rest days 3 days", "Difference"], "the header:");
    const row = (label) => {
      const start = cells.findIndex((text) => text === label);
      return cells.slice(start + 1, start + 4);
    };
    assertEqual(row("Calories (kcal)"), ["3,200", "2,400", "+800"], "calories:");
    assertEqual(row("Protein (g)"), ["180", "120", "+60"], "protein:");
    assertEqual(row("Carbs (g)"), ["320", "200", "+120"], "carbs:");
    if (cells.includes("Fat (g)")) throw new Error("fat was never entered, so it should not have a row");
    if (isShown(doc.getElementById("eating-note"))) throw new Error("three days on each side needs no caution");
    if (!doc.getElementById("eating-hint").innerText.includes("30 days")) throw new Error(`the hint reads "${doc.getElementById("eating-hint").innerText}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the training vs rest comparison explains itself when there is nothing to compare, or only one kind of day", async () => {
  const empty = screenTestData();
  empty.meals = [];
  const app = await openApp({ data: empty });
  try {
    showTab(app, "meals");
    if (!app.doc.getElementById("eating-compare").innerText.includes("Log some meals")) throw new Error("with no meals it should say what to do");
    if (app.doc.querySelector("#eating-compare .eating-table")) throw new Error("no table without meals");
  } finally {
    closeApp(app);
  }
  // Meals only on training days: a table with a dash on the rest side, and a note that it needs both.
  const oneSided = screenTestData();
  oneSided.entries = [workoutOn(daysAgo(1)), workoutOn(daysAgo(2))];
  oneSided.meals = [ateOn(daysAgo(1), { carbs: 300, calories: 3000 }, "a"), ateOn(daysAgo(2), { carbs: 320, calories: 3200 }, "b")];
  const second = await openApp({ data: oneSided });
  try {
    const doc = second.doc;
    showTab(second, "meals");
    const cells = [...doc.querySelectorAll("#eating-compare .eating-table > span")].map((cell) => cell.innerText.replace(/\s+/g, " ").trim());
    const start = cells.findIndex((text) => text === "Calories (kcal)");
    assertEqual(cells.slice(start + 1, start + 4), ["3,100", "—", "—"], "only training days:");
    if (!isShown(doc.getElementById("eating-note")) || !doc.getElementById("eating-note").innerText.includes("both training and rest days")) throw new Error("the note should say it needs both kinds of day");
  } finally {
    closeApp(second);
  }
  // A few days on one side: a caution, but still a comparison.
  const few = screenTestData();
  few.entries = [workoutOn(daysAgo(1))];
  few.meals = [ateOn(daysAgo(1), { carbs: 300, calories: 3000 }, "a"), ateOn(daysAgo(2), { carbs: 200, calories: 2400 }, "b")];
  const third = await openApp({ data: few });
  try {
    showTab(third, "meals");
    if (!third.doc.getElementById("eating-note").innerText.includes("Fewer than 3 days")) throw new Error("one day on each side should be called a rough guide");
  } finally {
    closeApp(third);
  }
});

test("log a food with its amount once, and next time typing just the grams scales the numbers", async () => {
  const data = screenTestData();
  data.meals = [];
  data.foodLibrary = [];
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const set = (id, value) => {
      byId(id).value = value;
      fireEvent(byId(id), byId(id).tagName === "SELECT" ? "change" : "input");
    };
    const numbers = () => ["meal-food-carbs", "meal-food-calories", "meal-food-protein"].map((id) => byId(id).value);
    showTab(app, "meals");

    // The first time: the amount and the numbers for it.
    set("meal-food-name", "Rice");
    set("meal-food-category", "carb");
    set("meal-food-amount", "200");
    set("meal-food-carbs", "90");
    set("meal-food-calories", "205");
    set("meal-food-protein", "4");
    byId("meal-add-food").click();
    byId("meal-save").click();
    assertEqual(savedData(app).meals[0].foods[0].grams, 200, "saved with its amount:");

    // The next meal: the name brings back last time's amount and numbers, and a new amount rescales them.
    set("meal-food-name", "Rice");
    assertEqual([byId("meal-food-amount").value, ...numbers()], ["200", "90", "205", "4"], "last time's amount and numbers:");
    set("meal-food-amount", "300");
    assertEqual(numbers(), ["135", "308", "6"], "scaled to 300 g:");
    // Clearing the amount leaves the numbers alone.
    set("meal-food-amount", "");
    assertEqual(numbers(), ["135", "308", "6"], "an empty amount changes nothing:");

    // The amount typed first, then the name, scales too.
    for (const id of ["meal-food-name", "meal-food-amount", "meal-food-carbs", "meal-food-calories", "meal-food-protein"]) set(id, "");
    set("meal-food-amount", "100");
    set("meal-food-name", "Rice");
    assertEqual([byId("meal-food-amount").value, ...numbers()], ["100", "45", "103", "2"], "amount first, then name:");
    byId("meal-add-food").click();
    const line = byId("meal-draft").innerText;
    if (!line.includes("Rice (100 g)") || !line.includes("45 g")) throw new Error(`the food's line reads "${line}"`);

    // Tapping the food in the list brings its amount back for changing.
    doc.querySelector("#meal-draft button.food-edit").click();
    assertEqual(byId("meal-food-amount").value, "100", "the amount when editing:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a remembered food saved without an amount keeps its numbers when an amount is typed, and learns the amount once saved", async () => {
  const data = screenTestData();
  data.meals = [];
  data.foodLibrary = [{ name: "Chicken", category: "protein", carbs: 0, protein: 31 }];
  const app = await openApp({ data });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const set = (id, value) => {
      byId(id).value = value;
      fireEvent(byId(id), "input");
    };
    showTab(app, "meals");
    set("meal-food-amount", "150");
    set("meal-food-name", "Chicken");
    assertEqual([byId("meal-food-amount").value, byId("meal-food-protein").value], ["150", "31"], "nothing to scale from, so the numbers stay and the amount stays:");
    byId("meal-add-food").click();
    byId("meal-save").click();
    assertEqual(savedData(app).foodLibrary.find((food) => food.name === "Chicken").grams, 150, "the library now knows the amount:");
    // From now on it scales.
    set("meal-food-name", "");
    set("meal-food-amount", "300");
    set("meal-food-name", "Chicken");
    assertEqual(byId("meal-food-protein").value, "62", "scaled from the learned amount:");
  } finally {
    closeApp(app);
  }
});

test("an amount of 0 or less is refused with a message, and the food is not added", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    showTab(app, "meals");
    for (const bad of ["0", "-5", "20000"]) {
      byId("meal-food-name").value = "Rice";
      byId("meal-food-carbs").value = "40";
      byId("meal-food-amount").value = bad;
      byId("meal-add-food").click();
      if (doc.querySelectorAll("#meal-draft li").length) throw new Error(`an amount of ${bad} should be refused`);
      if (!byId("meal-error").innerText.includes("amount must be above 0")) throw new Error(`for ${bad} the message reads "${byId("meal-error").innerText}"`);
    }
  } finally {
    closeApp(app);
  }
});

// ---------- Today screen ----------

const cardText = (doc, title) => {
  const card = [...doc.querySelectorAll("#today-cards .today-card")].find((node) => node.querySelector("h3").textContent.trim() === title);
  if (!card) throw new Error(`no "${title}" card on Today`);
  return card;
};

test("the app opens on Today, which has no bottom tabs, and the Today / Workout / Diet switch moves between them", async () => {
  const app = await openApp({ today: true });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const pressed = () => doc.querySelector(".section-switch button[aria-pressed='true']").dataset.section;
    if (byId("tab-today").classList.contains("hidden")) throw new Error("the app should open on Today");
    assertEqual(pressed(), "today", "the switch:");
    assertEqual(doc.querySelectorAll("#today-cards .today-card").length, 4, "four cards:");
    if (!doc.querySelector(".tabbar").classList.contains("hidden")) throw new Error("Today is a single page, so the bottom tabs should be hidden");
    assertEqual(doc.querySelector(".tabbar").getBoundingClientRect().height, 0, "and they take no room:");
    if (!byId("today-date").innerText.trim()) throw new Error("Today should say the date");

    doc.querySelector('.section-switch button[data-section="workout"]').click();
    if (byId("tab-log").classList.contains("hidden") || doc.querySelector(".tabbar").classList.contains("hidden")) throw new Error("Workout should open the Log tab with its bottom tabs");
    doc.querySelector('.section-switch button[data-section="today"]').click();
    if (byId("tab-today").classList.contains("hidden")) throw new Error("the Today button should come back to Today");
    assertEqual(pressed(), "today", "back on Today:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the workout card starts the routine due next from the program, or a free workout, and opens the Log tab", async () => {
  const app = await openApp({ today: true, data: programTestData({ routineIds: ["r1", "r2"], completed: 0, lastDate: "", deloadEvery: 0 }) });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    const card = cardText(doc, "Workout");
    if (!card.innerText.includes("week 1, day 1 of 2. Next: Push")) throw new Error(`the card reads "${card.innerText}"`);
    const [start, openLog] = card.querySelectorAll("button");
    assertEqual(start.innerText.trim(), "Start Push", "the start button:");
    start.click();
    if (byId("focus").classList.contains("hidden")) throw new Error("Start should open the focused workout");
    assertEqual(byId("focus-exercise").innerText.trim(), "Bench Press", "the routine's first exercise:");
    byId("focus-exit").click();
    if (byId("tab-today").classList.contains("hidden")) throw new Error("leaving the workout should leave Today showing");
    cardText(doc, "Workout").querySelectorAll("button")[1].click();
    if (byId("tab-log").classList.contains("hidden")) throw new Error("Open Log should show the Log tab");
  } finally {
    closeApp(app);
  }
  // With no program the start button begins a free workout, which opens on the list of exercises.
  const second = await openApp({ today: true });
  try {
    const doc = second.doc;
    const card = cardText(doc, "Workout");
    const start = card.querySelector("button");
    assertEqual(start.innerText.trim(), "Start free workout", "no program:");
    start.click();
    if (doc.getElementById("focus-pick").classList.contains("hidden")) throw new Error("a free workout opens on the exercise list");
    if (second.errors.length) throw new Error(`the app raised errors: ${second.errors.join("; ")}`);
  } finally {
    closeApp(second);
  }
});

test("the workout card says what was logged today, and the goal card shows progress or offers to set one", async () => {
  const data = screenTestData();
  data.entries = [...setsOn(daysAgo(0), "Bench Press", 3, "a"), ...setsOn(daysAgo(0), "Squat", 2, "b")];
  const app = await openApp({ today: true, data });
  try {
    const doc = app.doc;
    if (!cardText(doc, "Workout").innerText.includes("Logged today: 5 sets (exercises: 2)")) throw new Error(`the workout card reads "${cardText(doc, "Workout").innerText}"`);
    // No goal yet: this week's count and a button to set one, which opens the Workout settings.
    const noGoal = cardText(doc, "Weekly workout goal");
    if (!noGoal.innerText.includes("Workouts this week: 1")) throw new Error(`the goal card reads "${noGoal.innerText}"`);
    noGoal.querySelector("button").click();
    if (doc.getElementById("tab-log").classList.contains("hidden") || doc.getElementById("panel-workoutsettings").classList.contains("hidden")) throw new Error("the button should open the Workout settings");
    // With a goal: progress and the streak.
    app.win.eval("state.weeklyGoal = 3; saveState(); showTab('today');");
    const withGoal = cardText(doc, "Weekly workout goal");
    if (!withGoal.innerText.includes("Weekly goal: 1 of 3 this week") || !withGoal.innerText.includes("Week streak")) throw new Error(`the goal card reads "${withGoal.innerText}"`);
    app.win.eval("state.weeklyGoal = 1; saveState(); showTab('today');");
    if (!cardText(doc, "Weekly workout goal").innerText.includes("1 of 1 this week ✓")) throw new Error("a reached goal should be ticked");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the meals card shows today's food against the Plan, or says nothing is logged, and Add a meal opens today's form", async () => {
  const data = screenTestData();
  data.meals = [ateOn(daysAgo(0), { carbs: 100, calories: 2000, protein: 120 }, "today")];
  const app = await openApp({ today: true, data });
  try {
    const doc = app.doc;
    const text = cardText(doc, "Meals").innerText;
    for (const expected of ["Carbs this day: 100 g", "2,000", "120"]) {
      if (!text.includes(expected)) throw new Error(`the meals card should include "${expected}": "${text}"`);
    }
    // Whatever day the Meals tab was last on, Add a meal opens today's.
    app.win.eval(`selectMealDay("2020-01-01")`);
    app.win.eval("showTab('today')");
    cardText(doc, "Meals").querySelector("button").click();
    if (doc.getElementById("tab-meals").classList.contains("hidden") || doc.getElementById("meal-form-panel").classList.contains("hidden")) throw new Error("Add a meal should open the meal form on the Meals tab");
    assertEqual(doc.getElementById("meal-date").value, daysAgo(0), "the form is for today:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
  const empty = screenTestData();
  empty.meals = [];
  const second = await openApp({ today: true, data: empty });
  try {
    if (!cardText(second.doc, "Meals").innerText.includes("No meals logged yet today.")) throw new Error("an empty day should say so");
  } finally {
    closeApp(second);
  }
});

test("the water card counts today's glasses with plus and minus, whichever day the Meals tab was on", async () => {
  const data = screenTestData();
  data.water = { "2020-01-01": 4 };
  data.waterGoal = 8;
  const app = await openApp({ today: true, data });
  try {
    const doc = app.doc;
    const today = daysAgo(0);
    app.win.eval(`selectMealDay("2020-01-01")`);
    app.win.eval("showTab('today')");
    const buttons = () => cardText(doc, "Water").querySelectorAll("button");
    if (!cardText(doc, "Water").innerText.includes("Glasses of water: 0 of 8")) throw new Error(`the water card reads "${cardText(doc, "Water").innerText}"`);
    if (!buttons()[0].disabled) throw new Error("there is nothing to take off at 0");
    buttons()[1].click();
    buttons()[1].click();
    assertEqual([savedData(app).water[today], savedData(app).water["2020-01-01"]], [2, 4], "today went up, the other day did not:");
    if (!cardText(doc, "Water").innerText.includes("Glasses of water: 2 of 8")) throw new Error("the card should show 2");
    buttons()[0].click();
    buttons()[0].click();
    assertEqual(savedData(app).water[today], undefined, "back to none:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the header and the Today screen never run wider than the phone, even in the language with the longest button labels", async () => {
  const data = screenTestData();
  data.language = "ru";
  const app = await openApp({ today: true, data });
  try {
    const root = app.doc.documentElement;
    if (root.scrollWidth > root.clientWidth) throw new Error(`Today runs ${root.scrollWidth - root.clientWidth}px wider than the screen`);
    assertEqual(app.doc.querySelector('.section-switch button[data-section="today"]').textContent.trim(), "Сегодня", "the Russian label:");
  } finally {
    closeApp(app);
  }
});

test("Send to another phone hands the whole backup to the share sheet as a file that restores cleanly, and says so", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const nav = app.win.navigator;
    showTab(app, "history");
    doc.querySelector('#history-home .dash-card[data-panel="backup"]').click();
    if (!isShown(doc.getElementById("backup-send"))) throw new Error("the Backups panel should offer Send to another phone");
    const shared = [];
    Object.defineProperty(nav, "canShare", { configurable: true, value: (data) => Boolean(data.files && data.files.length) });
    Object.defineProperty(nav, "share", { configurable: true, value: async (data) => shared.push(data) });
    doc.getElementById("backup-send").click();
    await new Promise((resolve) => setTimeout(resolve, 80));
    assertEqual(shared.length, 1, "the share sheet opened once:");
    const [file] = shared[0].files;
    assertEqual([file.name, file.type], [`one-workout-a-day-${daysAgo(0)}.json`, "application/json"], "the file:");
    // The file is a normal backup: it reads back with everything that is saved here.
    const parsed = Logic.parseBackup(await file.text());
    if (parsed.error) throw new Error(`the shared file should be a valid backup, but: ${parsed.error}`);
    assertEqual(parsed.data.entries.length, savedData(app).entries.length, "every set is in it:");
    assertEqual(parsed.data.routines.length, savedData(app).routines.length, "and every routine:");
    if (!doc.getElementById("toast").innerText.includes("Backup shared")) throw new Error(`the message reads "${doc.getElementById("toast").innerText}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("without a share sheet the backup downloads instead and says so, and closing the sheet is not an error", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const nav = app.win.navigator;
    const toast = () => doc.getElementById("toast").innerText;
    // No sharing: the file is downloaded.
    const downloads = [];
    app.win.HTMLAnchorElement.prototype.click = function recordDownload() {
      downloads.push(this.download);
    };
    Object.defineProperty(nav, "canShare", { configurable: true, value: undefined });
    doc.getElementById("backup-send").click();
    assertEqual(downloads, [`one-workout-a-day-${daysAgo(0)}.json`], "downloaded:");
    if (!toast().includes("downloaded instead")) throw new Error(`the message reads "${toast()}"`);

    // Closing the share sheet without sending: nothing is said.
    Object.defineProperty(nav, "canShare", { configurable: true, value: () => true });
    Object.defineProperty(nav, "share", {
      configurable: true,
      value: async () => {
        throw new DOMException("closed", "AbortError");
      },
    });
    doc.getElementById("toast").textContent = "";
    doc.getElementById("backup-send").click();
    await new Promise((resolve) => setTimeout(resolve, 80));
    if (toast().trim() !== "") throw new Error(`closing the sheet should say nothing, but: "${toast()}"`);

    // Any other failure says so.
    Object.defineProperty(nav, "share", {
      configurable: true,
      value: async () => {
        throw new Error("broken");
      },
    });
    doc.getElementById("backup-send").click();
    await new Promise((resolve) => setTimeout(resolve, 80));
    if (!toast().includes("Could not share")) throw new Error(`a failure should say so, but: "${toast()}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// Picks a file in the backup chooser and waits until the app has answered: either the panel with the
// choices, or an error message. Reading a file takes a moment, so this waits for the answer instead of
// guessing how long it takes.
async function chooseBackupFile(app, text) {
  const files = new app.win.DataTransfer();
  files.items.add(new app.win.File([text], "backup.json", { type: "application/json" }));
  const input = app.doc.getElementById("backup-file");
  const error = app.doc.getElementById("backup-error");
  const panel = app.doc.getElementById("backup-merge");
  error.textContent = "";
  input.files = files.files;
  fireEvent(input, "change");
  for (let waited = 0; waited < 3000 && !error.textContent && panel.classList.contains("hidden"); waited += 50) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

// A second copy of the app on the same saved data, like closing the page and opening it again.
function reopenApp(app, { today = false } = {}) {
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.style.cssText = "position: absolute; left: -9999px; width: 375px; height: 812px; border: 0;";
    frame.src = `index.html?storage=${app.storage}`;
    frame.addEventListener("load", () => {
      if (!today) frame.contentWindow.showTab("log");
      resolve({ frame, doc: frame.contentDocument, win: frame.contentWindow });
    });
    document.body.append(frame);
  });
}

test("logging a set saves it, lists it, and keeps the weight and reps for the next set", async () => {
  const app = await openApp();
  try {
    chooseDay(app, QUIET_DAY);
    logSetInApp(app, "Squat", 225, 5);
    const list = app.doc.getElementById("today-list");
    if (!list.textContent.includes("Set 1") || !list.textContent.includes("225 lb × 5 reps")) throw new Error(`the list reads "${list.textContent}"`);
    assertEqual(setsOnQuietDay(app).map((e) => [e.exercise, e.weight, e.reps]), [["Squat", 225, 5]]);
    assertEqual([app.doc.getElementById("weight").value, app.doc.getElementById("reps").value], ["225", "5"]);
    logSetInApp(app, "Squat", 225, 4);
    if (!list.textContent.includes("Set 2")) throw new Error("the second set should be numbered Set 2");
    if (!app.doc.getElementById("toast").textContent.includes("Squat")) throw new Error("saving should show a message naming the exercise");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("a set with missing or wrong details is refused with a message and nothing is saved", async () => {
  const app = await openApp();
  try {
    chooseDay(app, QUIET_DAY);
    const error = () => app.doc.getElementById("form-error").textContent;
    for (const [exercise, weight, reps] of [["", 100, 5], ["Squat", 100, 0], ["Squat", 100, "abc"], ["Squat", -5, 5], ["Squat", 100, 101]]) {
      logSetInApp(app, exercise, weight, reps);
      if (!error()) throw new Error(`"${exercise}" ${weight} x ${reps} should have shown an error`);
      assertEqual(setsOnQuietDay(app).length, 0, `${exercise} ${weight} x ${reps}:`);
    }
    logSetInApp(app, "Squat", 100, 5);
    assertEqual([error(), setsOnQuietDay(app).length], ["", 1]);
  } finally {
    closeApp(app);
  }
});

test("a set heavier than the best so far gets a New record message, and a lighter one does not", async () => {
  const app = await openApp();
  try {
    chooseDay(app, QUIET_DAY);
    const toast = app.doc.getElementById("toast");
    logSetInApp(app, "Bench Press", 500, 1);
    if (!toast.classList.contains("record") || !toast.textContent.includes("New record")) throw new Error(`a 500 lb bench should be a record, but the message reads "${toast.textContent}"`);
    assertEqual([app.win.getComputedStyle(toast, "::before").animationName, app.win.getComputedStyle(toast, "::after").animationName], ["sparkle", "sparkle"]);
    logSetInApp(app, "Bench Press", 100, 8);
    if (toast.classList.contains("record")) throw new Error("a lighter set must not give a record message");
  } finally {
    closeApp(app);
  }
});

test("editing a set changes it, a bad value is refused, and Escape leaves it as it was", async () => {
  const app = await openApp();
  try {
    chooseDay(app, QUIET_DAY);
    logSetInApp(app, "Squat", 225, 5);
    const doc = app.doc;
    const editButton = () => [...doc.querySelectorAll("#today-list .entry button.link")].find((button) => button.textContent === "Edit");
    editButton().click();
    const [weight, reps] = doc.querySelectorAll("#today-list .entry.editing input[type=number]");
    const form = doc.querySelector("#today-list .entry.editing form");
    reps.value = "0";
    fireEvent(form, "submit");
    if (!doc.querySelector("#today-list .entry.editing .error").textContent) throw new Error("0 reps should be refused with a message");
    assertEqual(setsOnQuietDay(app)[0].reps, 5);
    weight.value = "230";
    reps.value = "6";
    fireEvent(form, "submit");
    if (!doc.getElementById("today-list").textContent.includes("230 lb × 6 reps")) throw new Error("the list should show the edited set");
    assertEqual(setsOnQuietDay(app).map((e) => [e.weight, e.reps]), [[230, 6]]);
    // Escape closes the editor without saving what was typed.
    editButton().click();
    const typed = doc.querySelectorAll("#today-list .entry.editing input[type=number]")[0];
    typed.value = "999";
    typed.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    if (doc.querySelector("#today-list .entry.editing")) throw new Error("Escape should close the editor");
    assertEqual(setsOnQuietDay(app)[0].weight, 230);
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("deleting a set removes it from the list and from the saved data", async () => {
  const app = await openApp();
  try {
    chooseDay(app, QUIET_DAY);
    logSetInApp(app, "Squat", 225, 5);
    logSetInApp(app, "Squat", 215, 5);
    const deleteButtons = () => [...app.doc.querySelectorAll("#today-list .entry button.link")].filter((button) => button.textContent === "Delete");
    deleteButtons()[0].click();
    assertEqual(setsOnQuietDay(app).map((e) => e.weight), [215]);
    deleteButtons()[0].click();
    assertEqual(setsOnQuietDay(app).length, 0);
    if (!app.doc.getElementById("today-list").textContent.includes("Nothing logged")) throw new Error("an empty day should say nothing is logged");
  } finally {
    closeApp(app);
  }
});

test("logged sets are still there after the app is closed and opened again", async () => {
  const app = await openApp();
  let again;
  try {
    chooseDay(app, QUIET_DAY);
    logSetInApp(app, "Squat", 225, 5);
    again = await reopenApp(app);
    const date = again.doc.getElementById("date");
    date.value = QUIET_DAY;
    fireEvent(date, "change");
    if (!again.doc.getElementById("today-list").textContent.includes("225 lb × 5 reps")) throw new Error("the set should still be listed after reopening");
  } finally {
    if (again) again.frame.remove();
    closeApp(app);
  }
});

test("a routine can be built, started on the Log tab, and deleted", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "routines");
    const name = doc.getElementById("routine-name");
    fireEvent(doc.getElementById("routine-form"), "submit");
    if (!doc.getElementById("routine-error").textContent) throw new Error("a routine with no name or exercises should be refused");
    name.value = "Leg Day";
    for (const exercise of ["Squat", "Romanian Deadlift"]) {
      doc.getElementById("routine-exercise-select").value = exercise;
      doc.getElementById("routine-add-exercise").click();
    }
    fireEvent(doc.getElementById("routine-form"), "submit");
    const made = savedData(app).routines.find((routine) => routine.name === "Leg Day");
    if (!made) throw new Error("the routine should be saved");
    assertEqual(made.exercises, ["Squat", "Romanian Deadlift"]);
    // Saving returns to the cards, and the new routine has one.
    if (doc.getElementById("routines-home").getClientRects().length === 0) throw new Error("saving should return to the routine cards");
    const cardFor = () => [...doc.querySelectorAll("#routine-list .dash-card")].find((candidate) => candidate.textContent.includes("Leg Day"));
    if (!cardFor().textContent.includes("Exercises: 2")) throw new Error(`the card reads "${cardFor().textContent}"`);
    // Tapping the card opens its panel; Start on the Log tab fills the exercises in as chips.
    cardFor().click();
    if (!doc.getElementById("panel-routine-view").getClientRects().length) throw new Error("tapping the card should open the routine's panel");
    assertEqual(doc.getElementById("routine-view-exercises").textContent.includes("Romanian Deadlift"), true);
    doc.getElementById("routine-view-start").click();
    assertEqual([...doc.querySelectorAll("#routine-checklist .chip")].map((chip) => chip.textContent), ["Squat", "Romanian Deadlift"]);
    // Delete it from its panel.
    showTab(app, "routines");
    cardFor().click();
    doc.getElementById("routine-view-delete").click();
    if (savedData(app).routines.some((routine) => routine.name === "Leg Day")) throw new Error("the routine should be gone");
    if (cardFor()) throw new Error("the card should be gone");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("a downloaded backup holds everything, and Replace everything puts that back, undoing later changes", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    // Catch the file the app offers for download instead of really downloading it.
    let downloaded = null;
    app.win.URL.createObjectURL = (file) => {
      downloaded = file;
      return "blob:test";
    };
    app.win.HTMLAnchorElement.prototype.click = () => {};
    const before = savedData(app);
    doc.getElementById("backup-download").click();
    if (!downloaded) throw new Error("Download backup should offer a file");
    const text = await downloaded.text();
    assertEqual(Logic.parseBackup(text).data.entries.length, before.entries.length);
    // Change things, then restore.
    chooseDay(app, QUIET_DAY);
    logSetInApp(app, "Squat", 225, 5);
    assertEqual(savedData(app).entries.length, before.entries.length + 1);
    await chooseBackupFile(app, text);
    app.win.confirm = () => false;
    doc.getElementById("backup-replace-go").click();
    assertEqual(savedData(app).entries.length, before.entries.length + 1, "declining the warning:");
    app.win.confirm = () => true;
    doc.getElementById("backup-replace-go").click();
    assertEqual(savedData(app).entries.length, before.entries.length, "after replacing:");
    if (!doc.getElementById("backup-merge").classList.contains("hidden")) throw new Error("the panel should close after replacing");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("a file that is not a backup is refused with a message and changes nothing", async () => {
  const app = await openApp();
  try {
    const before = JSON.stringify(savedData(app));
    for (const text of ["hello", "{}", JSON.stringify({ app: "something-else", data: {} })]) {
      await chooseBackupFile(app, text);
      if (!app.doc.getElementById("backup-error").textContent) throw new Error(`"${text}" should show an error`);
      if (!app.doc.getElementById("backup-merge").classList.contains("hidden")) throw new Error("no panel should show for a bad file");
      assertEqual(JSON.stringify(savedData(app)), before, `"${text}":`);
    }
  } finally {
    closeApp(app);
  }
});

// ---------- The Diet section ----------

// The number in a line such as "2,975 calories a day".
const caloriesIn = (text) => Number(text.replace(/[^\d]/g, ""));

function setPlanFields(app, fields) {
  for (const [id, value] of Object.entries(fields)) {
    const box = app.doc.getElementById(id);
    box.value = value;
    fireEvent(box, "change");
  }
}

test("the Workout and Diet switch changes the tabs along the bottom, and the app always opens on Today", async () => {
  const app = await openApp();
  let again;
  try {
    const doc = app.doc;
    const shown = (id) => !doc.getElementById(id).classList.contains("hidden");
    assertEqual(["nav-log", "nav-plan"].map(shown), [true, false]);
    doc.querySelector('.section-switch button[data-section="diet"]').click();
    assertEqual(["nav-log", "nav-progress", "nav-plan", "nav-weight"].map(shown), [false, false, true, true]);
    if (!shown("tab-plan") || shown("tab-log")) throw new Error("Diet should open the Plan tab");
    assertEqual(doc.querySelector('.section-switch button[data-section="diet"]').getAttribute("aria-pressed"), "true");
    doc.getElementById("nav-weight").click();
    doc.querySelector('.section-switch button[data-section="workout"]').click();
    if (!shown("tab-log")) throw new Error("Workout should open the Log tab again");
    doc.querySelector('.section-switch button[data-section="diet"]').click();
    if (!shown("tab-weight")) throw new Error("switching back to Diet should return to the Weight tab, where you left it");
    assertEqual(savedData(app).section, "diet");
    // Even with Diet open when it closed, the app opens on Today.
    again = await reopenApp(app, { today: true });
    if (again.doc.getElementById("tab-today").classList.contains("hidden")) throw new Error("reopening should land on Today");
    if (!again.doc.getElementById("tab-plan").classList.contains("hidden") || !again.doc.getElementById("tab-weight").classList.contains("hidden")) throw new Error("the Diet tabs should be closed");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    if (again) again.frame.remove();
    closeApp(app);
  }
});

test("the header stays one slim row with the switch in it", async () => {
  const app = await openApp();
  try {
    const row = app.doc.querySelector(".title-row").getBoundingClientRect();
    if (row.height > 60) throw new Error(`the header row is ${Math.round(row.height)}px tall, so something wrapped onto a second line`);
  } finally {
    closeApp(app);
  }
});

test("the Plan tab turns your details and goal into a calorie and protein target", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "plan");
    const target = () => caloriesIn(doc.querySelector("#plan-result .plan-target").textContent);
    const bulk = target();
    if (!/Protein: about \d+ g/.test(doc.getElementById("plan-result").textContent)) throw new Error("the plan should show a protein target");
    setPlanFields(app, { "plan-goal": "maintain" });
    const maintain = target();
    setPlanFields(app, { "plan-goal": "cut" });
    const cut = target();
    if (!(bulk > maintain && maintain > cut)) throw new Error(`bulk ${bulk}, maintain ${maintain} and cut ${cut} should go down in that order`);
    if (!doc.getElementById("plan-result").textContent.includes("fewer calories")) throw new Error("a cut should say how many fewer calories");
    // A faster pace takes more off.
    const steady = target();
    setPlanFields(app, { "plan-pace": "2" });
    if (!(target() < steady)) throw new Error("a faster cut should have a lower target");
    // In pounds mode height is typed as feet and inches, and saved in centimetres.
    setPlanFields(app, { "plan-feet": "5", "plan-inches": "10" });
    if (Math.abs(savedData(app).diet.heightCm - 177.8) > 0.1) throw new Error("5 ft 10 in should be saved as about 177.8 cm");
    assertEqual([doc.getElementById("plan-feet").value, doc.getElementById("plan-inches").value], ["5", "10"]);
    if (doc.getElementById("plan-height").offsetParent !== null) throw new Error("the centimetre box should be hidden in pounds mode");
    // In kilograms mode it is one box in centimetres, filled in with the same height.
    doc.querySelector('.unit-toggle button[data-unit="kg"]').click();
    if (doc.getElementById("plan-feet").offsetParent !== null) throw new Error("the feet box should be hidden in kilograms mode");
    assertEqual(doc.getElementById("plan-height").value, "177.8");
    setPlanFields(app, { "plan-height": "180" });
    assertEqual(savedData(app).diet.heightCm, 180);
    // A height that is not realistic is refused.
    doc.querySelector('.unit-toggle button[data-unit="lb"]').click();
    setPlanFields(app, { "plan-feet": "1", "plan-inches": "0" });
    if (!doc.getElementById("plan-error").textContent) throw new Error("1 ft should be refused as a height");
    assertEqual(savedData(app).diet.heightCm, 180);
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("the Plan tab says what is missing, refuses a bad age, and keeps what you enter", async () => {
  const app = await openApp();
  let again;
  try {
    const doc = app.doc;
    showTab(app, "plan");
    setPlanFields(app, { "plan-age": "" });
    if (!doc.getElementById("plan-result").textContent.includes("age")) throw new Error("it should say that the age is missing");
    setPlanFields(app, { "plan-age": "7" });
    if (!doc.getElementById("plan-error").textContent) throw new Error("an age of 7 should be refused with a message");
    assertEqual(savedData(app).diet.age, null);
    setPlanFields(app, { "plan-age": "28", "plan-sex": "female" });
    assertEqual([doc.getElementById("plan-error").textContent, savedData(app).diet.age, savedData(app).sex], ["", 28, "female"]);
    again = await reopenApp(app);
    assertEqual(again.doc.getElementById("plan-age").value, "28");
    app.win.eval("state.bodyweights = []; renderPlan();");
    if (!doc.getElementById("plan-result").textContent.includes("bodyweight")) throw new Error("with no bodyweight logged it should ask for one");
  } finally {
    if (again) again.frame.remove();
    closeApp(app);
  }
});

test("the Weight tab adds a bodyweight that shows on both sides, and its weekly check can adjust the target", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    // Three weeks of readings gaining a pound a week; the goal (bulk, steady) is half a pound.
    app.win.eval(`state.bodyweights = [21, 14, 7, 1].map((daysAgo, i) => ({ date: Logic.toDateString(new Date(Date.now() - daysAgo * 86400000)), weight: 180 + i })); renderWeight();`);
    showTab(app, "weight");
    const check = doc.getElementById("diet-check");
    if (!check.textContent.includes("fewer calories") || !check.textContent.includes("250")) throw new Error(`the weekly check reads "${check.textContent}"`);
    showTab(app, "plan");
    const before = caloriesIn(doc.querySelector("#plan-result .plan-target").textContent);
    showTab(app, "weight");
    doc.querySelector("#diet-check button.primary").click();
    assertEqual(savedData(app).diet.adjust, -250);
    showTab(app, "plan");
    assertEqual(caloriesIn(doc.querySelector("#plan-result .plan-target").textContent), before - 250);
    if (!doc.getElementById("plan-result").textContent.includes("Adjusted by")) throw new Error("the plan should say it has been adjusted");
    [...doc.querySelectorAll("#plan-result button")].find((button) => button.textContent.includes("Reset")).click();
    assertEqual([savedData(app).diet.adjust, caloriesIn(doc.querySelector("#plan-result .plan-target").textContent)], [0, before]);
    // Adding today's weight here also puts it in the Progress tab's log.
    showTab(app, "weight");
    doc.getElementById("diet-weight").value = "185";
    fireEvent(doc.getElementById("diet-weight-form"), "submit");
    const todayString = Logic.toDateString(new Date());
    assertEqual(savedData(app).bodyweights.filter((b) => b.date === todayString).map((b) => b.weight), [185]);
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("with too few weigh-ins the weekly check says what is needed instead of guessing", async () => {
  const app = await openApp();
  try {
    app.win.eval(`state.bodyweights = [{ date: Logic.toDateString(new Date()), weight: 180 }]; renderWeight();`);
    showTab(app, "weight");
    const text = app.doc.getElementById("diet-check").textContent;
    if (!text.includes("at least 3 times")) throw new Error(`the weekly check reads "${text}"`);
    if (app.doc.querySelector("#diet-check button")) throw new Error("there is nothing to apply yet");
  } finally {
    closeApp(app);
  }
});

test("choosing a backup file offers Merge, which adds only what is new and does nothing the second time", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "history");
    const saved = () => JSON.parse(app.win.localStorage.getItem(app.storage));
    const before = saved();
    const backup = Logic.makeBackup({ ...before, entries: [...before.entries, { id: "from-phone", date: "2026-10-02", exercise: "Squat", weight: 225, reps: 5 }] }, "2026-10-03T08:00:00.000Z");
    const chooseFile = async () => {
      const files = new app.win.DataTransfer();
      files.items.add(new app.win.File([JSON.stringify(backup)], "backup.json", { type: "application/json" }));
      const input = doc.getElementById("backup-file");
      input.files = files.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      // Reading the file takes a moment; wait for the panel to appear instead of guessing how long.
      for (let waited = 0; waited < 3000 && doc.getElementById("backup-merge").classList.contains("hidden"); waited += 50) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    await chooseFile();
    const panel = doc.getElementById("backup-merge");
    if (panel.classList.contains("hidden")) throw new Error("choosing a backup should show the Merge panel");
    if (!doc.getElementById("backup-merge-counts").textContent.includes("New sets: 1")) throw new Error(`the panel reads "${doc.getElementById("backup-merge-counts").textContent}"`);
    doc.getElementById("backup-merge-go").click();
    const after = saved();
    if (after.entries.length !== before.entries.length + 1) throw new Error("merging should add exactly the one new set");
    if (!panel.classList.contains("hidden")) throw new Error("the panel should close after merging");
    await chooseFile();
    if (!doc.getElementById("backup-merge-go").disabled) throw new Error("with nothing new, Merge should be disabled");
    if (!doc.getElementById("backup-merge-summary").textContent.includes("already here")) throw new Error("the panel should say everything is already here");
    doc.getElementById("backup-merge-cancel").click();
    if (!panel.classList.contains("hidden") || saved().entries.length !== after.entries.length) throw new Error("Cancel should change nothing");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("a measurement named by the user can be added, measured, renamed and deleted", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    app.win.confirm = () => true;
    showTab(app, "progress");
    const fire = (node, type) => node.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
    const saved = () => JSON.parse(app.win.localStorage.getItem(app.storage));
    const nameBox = doc.getElementById("measure-custom-name");
    const addCustom = (name) => {
      nameBox.value = name;
      fire(doc.getElementById("measure-custom-form"), "submit");
    };
    addCustom("neck");
    if (!doc.getElementById("measure-custom-error").textContent) throw new Error("copying a built-in name should show an error");
    addCustom("Wrist");
    if (doc.getElementById("measure-name").value !== "Wrist") throw new Error("the new measurement should be chosen in the list");
    doc.getElementById("measure-value").value = "6.5";
    fire(doc.getElementById("measure-form"), "submit");
    const reading = saved().measurements.find((m) => m.name === "Wrist");
    if (!reading || Math.abs(reading.cm - 16.51) > 0.01) throw new Error("the reading should be saved under the new name, in cm");
    // Rename: the reading follows.
    doc.querySelector("#measure-custom-list .routine-card .link").click();
    doc.querySelector("#measure-custom-list form input").value = "Left wrist";
    fire(doc.querySelector("#measure-custom-list form"), "submit");
    const afterRename = saved();
    if (afterRename.customMeasurements[0] !== "Left wrist" || !afterRename.measurements.some((m) => m.name === "Left wrist")) throw new Error("renaming should move the reading to the new name");
    if (doc.getElementById("measure-name").value !== "Left wrist") throw new Error("the renamed measurement should stay chosen");
    // Delete: the name and its reading go.
    [...doc.querySelectorAll("#measure-custom-list .routine-card .link")][1].click();
    const afterDelete = saved();
    if (afterDelete.customMeasurements.length !== 0 || afterDelete.measurements.some((m) => m.name === "Left wrist")) throw new Error("deleting should remove the name and its readings");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("measuring the left and right sides shows how they compare", async () => {
  const app = await openApp();
  try {
    const tab = showTab(app, "progress");
    const doc = app.doc;
    const picker = doc.getElementById("measure-name");
    if ([...picker.options].some((option) => option.value === "Arm")) throw new Error("the old Upper arm should not be offered without readings");
    const add = (name, value) => {
      picker.value = name;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
      doc.getElementById("measure-value").value = value;
      doc.getElementById("measure-form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    };
    add("LeftArm", "13");
    if (doc.getElementById("measure-compare").textContent !== "") throw new Error("one side alone should not show a comparison");
    add("RightArm", "13.5");
    const text = doc.getElementById("measure-compare").textContent;
    if (!text.includes("right side is 0.5 in bigger")) throw new Error(`the comparison reads "${text}"`);
    if (!tab.querySelector("#measure-chart")) throw new Error("the chart is missing");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("a routine exercise can be swapped for today only, keeps its target, and can be put back", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const fire = (node, type) => node.dispatchEvent(new Event(type, { bubbles: true }));
    const routine = doc.getElementById("routine-select");
    routine.value = "r1";
    fire(routine, "change");
    const chips = () => [...doc.querySelectorAll("#routine-checklist .chip")].map((chip) => chip.textContent);
    const swapRow = doc.getElementById("swap");
    if (!swapRow.classList.contains("hidden")) throw new Error("the Swap row should wait until an exercise is chosen");
    doc.querySelector("#routine-checklist .chip").click();
    if (swapRow.classList.contains("hidden")) throw new Error("choosing a routine exercise should show the Swap row");
    // Squat is not in the Push routine; it takes over Bench Press's slot and its 3-set target.
    const choice = doc.getElementById("swap-select");
    choice.value = "Squat";
    fire(choice, "change");
    if (!chips()[0].includes("Squat") || !chips()[0].includes("⇄") || !chips()[0].includes("/3")) throw new Error(`the first chip reads "${chips()[0]}"`);
    if (doc.getElementById("exercise").value !== "Squat") throw new Error("the form should switch to the new exercise");
    if (!chips()[1].includes("Overhead Press")) throw new Error("the other chips should not change");
    const saved = JSON.parse(app.win.localStorage.getItem(app.storage));
    if (JSON.stringify(Object.values(saved.routineSwaps)[0]) !== '{"r1":{"0":"Squat"}}') throw new Error("the swap should be saved for today");
    if (JSON.stringify(saved.routines[0].exercises) !== '["Bench Press","Overhead Press"]') throw new Error("the routine itself must not change");
    // Putting it back.
    doc.getElementById("swap-undo").click();
    if (chips()[0].includes("Squat") || !chips()[0].includes("Bench Press")) throw new Error(`after undo the first chip reads "${chips()[0]}"`);
    if (Object.keys(JSON.parse(app.win.localStorage.getItem(app.storage)).routineSwaps).length !== 0) throw new Error("undoing should leave no swap saved");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("warm-up sets can be logged from the Log tab and never count as a record", async () => {
  const app = await openApp();
  try {
    const exerciseBox = app.doc.getElementById("exercise");
    exerciseBox.value = "Bench Press";
    exerciseBox.dispatchEvent(new Event("input", { bubbles: true }));
    const weight = app.doc.getElementById("weight");
    weight.value = "400";
    weight.dispatchEvent(new Event("input", { bubbles: true }));
    const summary = app.doc.getElementById("warmup-summary").textContent;
    if (!summary.startsWith("Warm-up: 45×10")) throw new Error(`the warm-up summary reads "${summary}"`);
    const buttons = () => [...app.doc.querySelectorAll("#warmup-list button")];
    if (buttons().length < 3) throw new Error("expected a Log button for each warm-up set");
    // The heaviest warm-up is far above the 140 lb best in the sample data, so it would be a record if it counted.
    buttons()[buttons().length - 1].click();
    if (!app.doc.getElementById("today-list").textContent.includes("Warm-up 1")) throw new Error("the logged set should show as Warm-up 1");
    if (!buttons()[buttons().length - 1].disabled) throw new Error("a logged warm-up's button should be disabled");
    if (app.doc.querySelector("#toast.record")) throw new Error("a warm-up must not give a New record message");
    const tab = showTab(app, "progress");
    const bench = [...tab.querySelectorAll("#records-list .record-row")].find((row) => row.textContent.includes("Bench Press"));
    if (!bench || !bench.textContent.includes("140 lb")) throw new Error(`the Bench Press record should still be 140 lb, but reads "${bench && bench.textContent}"`);
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("typing a weight shows which plates to load on each side, in lb and kg, and remembers the bar", async () => {
  const app = await openApp();
  try {
    const weight = app.doc.getElementById("weight");
    const type = (value) => {
      weight.value = value;
      weight.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const summary = () => app.doc.getElementById("plates-summary").textContent;
    const exerciseBox = app.doc.getElementById("exercise");
    exerciseBox.value = "Bench Press";
    exerciseBox.dispatchEvent(new Event("input", { bubbles: true }));
    assertEqual(summary(), "Plate calculator");
    type("185");
    assertEqual(summary(), "Plates: 45 + 25 each side");
    app.doc.getElementById("plates").open = true;
    const detail = app.doc.getElementById("plates-detail").textContent;
    if (!detail.includes("Bar 45 lb") || !detail.includes("= 185 lb")) throw new Error(`the detail should show the bar and the total, but reads "${detail}"`);
    type("186");
    assertEqual(summary(), "Closest 185 lb: 45 + 25 each side");
    type("30");
    if (!summary().includes("Lighter than the bar (45 lb)")) throw new Error(`reads "${summary()}"`);
    type("45");
    assertEqual(summary(), "Just the bar");
    type("");
    assertEqual(summary(), "Plate calculator");
    // In kilograms the bar and the plates change with the unit.
    app.doc.querySelector('.unit-toggle button[data-unit="kg"]').click();
    type("100");
    assertEqual(summary(), "Plates: 25 + 15 each side");
    // A lighter bar changes the answer, and the choice is saved for next time.
    const bar = app.doc.getElementById("bar-select");
    bar.value = "15";
    bar.dispatchEvent(new Event("change", { bubbles: true }));
    assertEqual(summary(), "Plates: 25 + 15 + 2.5 each side");
    assertEqual(JSON.parse(localStorage.getItem(app.storage)).barWeight, { lb: 45, kg: 15 });
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("an exercise note is added under the chosen exercise, shown at a glance, and kept for that exercise only", async () => {
  const app = await openApp();
  try {
    const choose = (name) => {
      const box = app.doc.getElementById("exercise");
      box.value = name;
      box.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const row = app.doc.getElementById("exercise-note");
    const summary = () => app.doc.getElementById("exercise-note-summary").textContent;
    if (!row.classList.contains("hidden")) throw new Error("with no exercise chosen there is nothing to attach a note to");
    choose("Bench Press");
    assertEqual([row.classList.contains("hidden"), summary()], [false, "Add a note"]);
    const text = app.doc.getElementById("exercise-note-text");
    text.value = "  Wide grip,\nseat at 3  ";
    text.dispatchEvent(new Event("change", { bubbles: true }));
    assertEqual(summary(), "Note: Wide grip, seat at 3");
    assertEqual(JSON.parse(localStorage.getItem(app.storage)).exerciseNotes, { "Bench Press": "Wide grip,\nseat at 3" });
    choose("Squat");
    assertEqual(summary(), "Add a note");
    choose("Bench Press");
    assertEqual([summary(), text.value], ["Note: Wide grip, seat at 3", "Wide grip,\nseat at 3"]);
    text.value = "";
    text.dispatchEvent(new Event("change", { bubbles: true }));
    assertEqual([summary(), JSON.parse(localStorage.getItem(app.storage)).exerciseNotes], ["Add a note", {}]);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the plate calculator shows only for barbell exercises, and a new exercise opts in with a checkbox", async () => {
  const app = await openApp();
  try {
    const choose = (name) => {
      const box = app.doc.getElementById("exercise");
      box.value = name;
      box.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const shown = () => !app.doc.getElementById("plates").classList.contains("hidden");
    assertEqual(shown(), false);
    const results = {};
    for (const name of ["Bench Press", "Incline Dumbbell Press", "Squat", "Lat Pulldown", "Bicep Curl", "Leg Press", "Deadlift"]) {
      choose(name);
      results[name] = shown();
    }
    assertEqual(results, { "Bench Press": true, "Incline Dumbbell Press": false, "Squat": true, "Lat Pulldown": false, "Bicep Curl": false, "Leg Press": false, "Deadlift": true });
    // A new exercise: no plates until the box is ticked.
    choose("Landmine Press");
    assertEqual(app.doc.getElementById("muscle-row").classList.contains("hidden"), false);
    const box = app.doc.getElementById("barbell-check");
    assertEqual(shown(), false);
    box.checked = true;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    assertEqual(shown(), true);
    box.checked = false;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    assertEqual(shown(), false);
    box.checked = true;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    logSetInApp(app, "Landmine Press", 60, 8);
    assertEqual([JSON.parse(localStorage.getItem(app.storage)).barbellExercises, box.checked, shown()], [{ "Landmine Press": true }, false, true]);
    choose("Bicep Curl");
    assertEqual(shown(), false);
    choose("Landmine Press");
    assertEqual(shown(), true);
    // Editing it in My exercises: the card says Barbell, and unticking the box takes the plates away.
    const routines = showTab(app, "routines");
    const card = [...routines.querySelectorAll("#my-exercises .routine-card")].find((node) => node.textContent.includes("Landmine Press"));
    if (!card.textContent.includes("Barbell")) throw new Error(`the card should say Barbell, but reads "${card.textContent}"`);
    card.querySelector("button.link").click();
    const form = routines.querySelector("#my-exercises form");
    const checkbox = form.querySelector('input[type="checkbox"]');
    assertEqual(checkbox.checked, true);
    checkbox.checked = false;
    form.requestSubmit();
    assertEqual(JSON.parse(localStorage.getItem(app.storage)).barbellExercises, {});
    showTab(app, "log");
    choose("Landmine Press");
    assertEqual(shown(), false);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("opening the gear shows an offline status that settles on one of the three messages", async () => {
  const app = await openApp();
  try {
    const messages = ["ready", "notReady", "unavailable"].map((name) => registeredLanguages.en.strings[`offlineStatus.${name}`]);
    const status = app.doc.getElementById("offline-status");
    app.doc.getElementById("display-toggle").click();
    for (let waited = 0; waited < 2000 && !messages.includes(status.textContent); waited += 50) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (!messages.includes(status.textContent)) throw new Error(`the status never settled, and reads "${status.textContent}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the gear in the header opens and closes the display settings", async () => {
  const app = await openApp();
  try {
    const gear = app.doc.getElementById("display-toggle");
    const panel = app.doc.getElementById("display-panel");
    assertEqual([panel.classList.contains("hidden"), gear.getAttribute("aria-expanded")], [true, "false"]);
    gear.click();
    assertEqual([panel.classList.contains("hidden"), gear.getAttribute("aria-expanded")], [false, "true"]);
    gear.click();
    assertEqual([panel.classList.contains("hidden"), gear.getAttribute("aria-expanded")], [true, "false"]);
  } finally {
    closeApp(app);
  }
});

test("no text key shows through on any tab in any language", async () => {
  const app = await openApp();
  try {
    // Every key any language defines, so a key missing from one language is still recognised if it shows.
    const keys = [...new Set(Object.values(registeredLanguages).flatMap((language) => Object.keys(language.strings)))];
    const select = app.doc.getElementById("language-select");
    app.doc.getElementById("display-panel").classList.remove("hidden"); // so its text is read too
    // Open a routine for editing, so its target boxes and their labels are on screen too.
    showTab(app, "routines");
    app.doc.querySelector("#routine-list .dash-card").click();
    app.doc.getElementById("routine-view-edit").click();
    for (const code of Object.keys(registeredLanguages)) {
      select.value = code;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      for (const name of TAB_NAMES) {
        const tab = showTab(app, name);
        // Closed sections hide their text, so open every one before reading the screen.
        for (const details of tab.querySelectorAll("details")) details.open = true;
        const attributes = [...tab.querySelectorAll("[aria-label], [placeholder], [title]")].map(
          (node) => `${node.getAttribute("aria-label")} ${node.getAttribute("placeholder")} ${node.title}`,
        );
        const shown = `${tab.innerText} ${app.doc.querySelector("header").innerText} ${attributes.join(" ")}`;
        const raw = keys.filter((key) => shown.includes(key));
        if (raw.length) throw new Error(`${code}, ${name} tab: shows the key ${raw.slice(0, 3).join(", ")}`);
      }
    }
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Show the results ----------

function showResults() {
  const failed = results.filter((result) => result.error);
  document.title = failed.length ? `FAIL ${failed.length} of ${results.length}` : `PASS ${results.length} of ${results.length}`;
  document.getElementById("summary").textContent = failed.length
    ? `${failed.length} of ${results.length} tests failed`
    : `All ${results.length} tests passed`;
  document.getElementById("results").replaceChildren(
    ...results.map((result) => {
      const item = document.createElement("li");
      item.className = result.error ? "fail" : "pass";
      item.textContent = result.error ? `FAIL: ${result.name}: ${result.error.message}` : `PASS: ${result.name}`;
      return item;
    }),
  );
}

test("the settings gear has a Workout terms section that explains the jargon", async () => {
  const app = await openApp();
  try {
    app.doc.getElementById("display-toggle").click();
    const glossary = app.doc.querySelector("#display-panel #glossary");
    if (!glossary) throw new Error("the settings panel has no #glossary section");
    const terms = [...glossary.querySelectorAll("dt")].map((term) => term.textContent.trim());
    for (const needed of ["Set", "Rep", "One-rep max", "Plateau", "Muscle group", "Routine"]) {
      if (!terms.includes(needed)) throw new Error(`the glossary does not explain "${needed}"`);
    }
    for (const definition of glossary.querySelectorAll("dd")) {
      if (definition.textContent.trim().length < 20) throw new Error(`a definition is too short: "${definition.textContent}"`);
    }
    if (/glossary\./.test(glossary.textContent)) throw new Error("a raw text key shows in the glossary");
  } finally {
    closeApp(app);
  }
});

// ---------- Getting-started walkthrough ----------

const tourIsOpen = (app) => !app.doc.getElementById("tour").classList.contains("hidden");
const tourTitle = (app) => app.doc.getElementById("tour-title").textContent.trim();
const tourButton = (app, id) => app.doc.getElementById(id);

test("a brand-new device opens the walkthrough, and Next steps through all 9 steps to Got it", async () => {
  const app = await openApp({ brandNew: true });
  try {
    if (!tourIsOpen(app)) throw new Error("a first-time visitor should see the walkthrough");
    assertEqual(app.doc.getElementById("tour-step").textContent.trim(), "1 of 9");
    if (!tourButton(app, "tour-back").classList.contains("hidden")) throw new Error("there is no screen before the first one, so Back should be hidden");
    const titles = [tourTitle(app)];
    for (let step = 2; step <= 9; step += 1) {
      tourButton(app, "tour-next").click();
      assertEqual(app.doc.getElementById("tour-step").textContent.trim(), `${step} of 9`);
      titles.push(tourTitle(app));
    }
    assertEqual(new Set(titles).size, 9, "each step should have its own title:");
    if (!/weight/i.test(titles[2])) throw new Error(`the third screen should answer what weight to start with, but is titled "${titles[2]}"`);
    if (!tourButton(app, "tour-skip").classList.contains("hidden")) throw new Error("Skip should go away on the last screen");
    assertEqual(tourButton(app, "tour-next").textContent.trim(), "Got it");
    tourButton(app, "tour-back").click();
    assertEqual(app.doc.getElementById("tour-step").textContent.trim(), "8 of 9");
    tourButton(app, "tour-next").click();
    tourButton(app, "tour-next").click();
    if (tourIsOpen(app)) throw new Error("Got it should close the walkthrough");
    if (app.errors.length) throw new Error(app.errors.join("; "));
  } finally {
    closeApp(app);
  }
});

test("the walkthrough does not come back after Got it or Skip", async () => {
  for (const finish of ["skip", "done"]) {
    const app = await openApp({ brandNew: true });
    let second;
    try {
      if (finish === "skip") {
        tourButton(app, "tour-skip").click();
      } else {
        for (let step = 1; step <= 9; step += 1) tourButton(app, "tour-next").click();
      }
      if (tourIsOpen(app)) throw new Error(`${finish} should close the walkthrough`);
      second = await reopenApp(app);
      if (!second.doc.getElementById("tour") || !second.doc.getElementById("tour").classList.contains("hidden")) {
        throw new Error(`the walkthrough came back after ${finish}`);
      }
    } finally {
      if (second) second.frame.remove();
      closeApp(app);
    }
  }
});

test("someone who already has data is not shown the walkthrough", async () => {
  const app = await openApp();
  try {
    if (!app.doc.getElementById("tour")) throw new Error("the page has no walkthrough at all");
    if (tourIsOpen(app)) throw new Error("existing users should not get the walkthrough");
  } finally {
    closeApp(app);
  }
});

test("the settings gear can reopen the walkthrough at the first screen", async () => {
  const app = await openApp();
  try {
    app.doc.getElementById("display-toggle").click();
    const reopen = app.doc.getElementById("tour-open");
    if (!reopen) throw new Error("the settings panel has no button to reopen the walkthrough");
    reopen.click();
    if (!tourIsOpen(app)) throw new Error("the button did not open the walkthrough");
    assertEqual(app.doc.getElementById("tour-step").textContent.trim(), "1 of 9");
    tourButton(app, "tour-skip").click();
    if (tourIsOpen(app)) throw new Error("Skip should close it again");
  } finally {
    closeApp(app);
  }
});

test("the last walkthrough screen can take you to the Workout terms", async () => {
  const app = await openApp();
  try {
    app.doc.getElementById("tour-open").click();
    for (let step = 1; step < 9; step += 1) tourButton(app, "tour-next").click();
    tourButton(app, "tour-terms").click();
    if (tourIsOpen(app)) throw new Error("the walkthrough should close");
    if (app.doc.getElementById("display-panel").classList.contains("hidden")) throw new Error("the settings panel should be open");
    if (!app.doc.getElementById("glossary").open) throw new Error("the Workout terms should be open");
  } finally {
    closeApp(app);
  }
});

test("each guided step goes to its real screen and spotlights the thing it explains, with the card out of the way", async () => {
  const app = await openApp({ brandNew: true });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    // Step number -> the screen it shows and the element it points at (null for a plain card).
    const steps = {
      1: ["log", null],
      2: ["log", null],
      3: ["log", "#log-form .row"],
      4: ["log", "#log-form button.primary"],
      5: ["routines", '#routines-home .dash-card[data-panel="routine-form"]'],
      6: ["routines", '#routines-home .dash-card[data-panel="program"]'],
      7: ["log", ".tabbar"],
      8: ["log", ".section-switch"],
      9: ["log", "#display-toggle"],
    };
    const overlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    // The spotlight glides to its next place; measure it where it ends up.
    byId("tour-spot").style.transition = "none";
    for (let step = 1; step <= 9; step += 1) {
      if (step > 1) byId("tour-next").click();
      app.win.eval("positionTourSpot()");
      const [tab, selector] = steps[step];
      if (doc.getElementById(`tab-${tab}`).classList.contains("hidden")) throw new Error(`step ${step} should show the ${tab} screen`);
      assertEqual(byId("tour").classList.contains("spotlight"), selector !== null, `step ${step} spotlight:`);
      if (!selector) continue;
      const target = doc.querySelector(selector);
      if (!target || target.getClientRects().length === 0) throw new Error(`step ${step}: ${selector} is not on screen`);
      const box = target.getBoundingClientRect();
      const spot = byId("tour-spot").getBoundingClientRect();
      // The spotlight hugs the element, with a small margin (and a little give for a tab still fading in).
      for (const [name, got, want] of [["left", spot.left, box.left - 6], ["top", spot.top, box.top - 6], ["right", spot.right, box.right + 6], ["bottom", spot.bottom, box.bottom + 6]]) {
        if (Math.abs(got - want) > 8) throw new Error(`step ${step}: the spotlight's ${name} is ${Math.round(got)} but should be about ${Math.round(want)}`);
      }
      const card = doc.querySelector(".tour-card").getBoundingClientRect();
      if (overlap(card, box)) throw new Error(`step ${step}: the card covers what it explains (${selector})`);
      if (!byId("tour").classList.contains("spot-top") && !byId("tour").classList.contains("spot-bottom")) throw new Error(`step ${step}: the card has no side`);
    }
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a step whose element is not on screen falls back to a plain card", async () => {
  const app = await openApp({ brandNew: true });
  try {
    const doc = app.doc;
    // Step 3 points at the weight row; take the whole form off screen.
    doc.getElementById("tour-next").click();
    doc.getElementById("tour-next").click();
    doc.getElementById("log-form").style.display = "none";
    app.win.eval("positionTourSpot()");
    if (doc.getElementById("tour").classList.contains("spotlight")) throw new Error("with nothing to point at it should be a plain card");
    if (!doc.getElementById("tour-spot").classList.contains("hidden")) throw new Error("the spotlight should be hidden");
    if (isShown(doc.getElementById("tour-spot"))) throw new Error("the spotlight is still drawn");
  } finally {
    closeApp(app);
  }
});

test("the walkthrough brings you back to the screen you were on when it closes", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "progress");
    doc.getElementById("display-toggle").click();
    doc.getElementById("tour-open").click();
    if (!doc.getElementById("display-panel").classList.contains("hidden")) throw new Error("the settings panel should close, so the gear is clear");
    for (let step = 1; step < 6; step += 1) doc.getElementById("tour-next").click();
    if (doc.getElementById("tab-routines").classList.contains("hidden")) throw new Error("step 6 should show the Routines screen");
    tourButton(app, "tour-skip").click();
    if (!doc.getElementById("tab-routines").classList.contains("hidden")) throw new Error("the walkthrough should leave the Routines screen");
    if (doc.getElementById("tab-progress").classList.contains("hidden")) throw new Error("Skip should go back to Progress");
    // Finishing does the same, from the Meals screen of the Diet section.
    showTab(app, "meals");
    doc.getElementById("tour-open").click();
    for (let step = 1; step <= 9; step += 1) doc.getElementById("tour-next").click();
    if (doc.getElementById("tab-meals").classList.contains("hidden")) throw new Error("Got it should go back to Meals");
    assertEqual(doc.querySelector(".section-switch button[aria-pressed='true']").dataset.section, "diet", "the Diet section is back:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Meal tracker ----------

// Fills in the food row and adds it to the meal being built, the way a person would.
// Saved meals show one line until tapped; this opens them all, so a test can read their foods and notes.
function expandMeals(doc) {
  for (const toggle of doc.querySelectorAll("#meal-list .meal-toggle[aria-expanded='false']")) toggle.click();
}

function addFoodToDraft(app, name, category, carbs, calories = "", protein = "", fat = "") {
  const set = (id, value) => {
    const field = app.doc.getElementById(id);
    field.value = value;
    field.dispatchEvent(new Event(field.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  };
  set("meal-food-name", name);
  set("meal-food-category", category);
  set("meal-food-carbs", carbs);
  if (calories !== "") set("meal-food-calories", calories);
  if (protein !== "") set("meal-food-protein", protein);
  if (fat !== "") set("meal-food-fat", fat);
  app.doc.getElementById("meal-add-food").click();
}

test("logging lunch with chicken, rice and broccoli shows each food's category and the day's carbs", async () => {
  const app = await openApp();
  try {
    const tab = showTab(app, "meals");
    if (tab.classList.contains("hidden")) throw new Error("the meals tab did not open");
    app.doc.getElementById("meal-type").value = "lunch";
    addFoodToDraft(app, "Chicken", "protein", "");
    addFoodToDraft(app, "Rice", "carb", "45");
    addFoodToDraft(app, "Broccoli", "vegetable", "6");
    app.doc.getElementById("meal-save").click();
    expandMeals(app.doc);
    const meals = [...app.doc.querySelectorAll("#meal-list .meal")];
    assertEqual(meals.length, 1, "meals listed:");
    const text = meals[0].innerText;
    for (const expected of ["Lunch", "Chicken", "Protein", "Rice", "Carb", "Broccoli", "Vegetable", "51"]) {
      if (!text.includes(expected)) throw new Error(`the meal does not show "${expected}": ${text}`);
    }
    if (!app.doc.getElementById("meal-day-total").innerText.includes("51")) throw new Error("the day total should say 51 g of carbs");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("foods typed into a meal are remembered, with their category and carbs, for the next meal", async () => {
  const app = await openApp();
  try {
    showTab(app, "meals");
    addFoodToDraft(app, "Rice", "carb", "45");
    app.doc.getElementById("meal-save").click();
    const options = [...app.doc.querySelectorAll("#meal-food-options option")].map((node) => node.value);
    if (!options.includes("Rice")) throw new Error(`Rice is not offered again: ${options}`);
    const name = app.doc.getElementById("meal-food-name");
    name.value = "rice";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    assertEqual(app.doc.getElementById("meal-food-category").value, "carb", "category filled in:");
    assertEqual(app.doc.getElementById("meal-food-carbs").value, "45", "carbs filled in:");
  } finally {
    closeApp(app);
  }
});

test("a meal with no foods, a food with no name or impossible carbs is refused with a message", async () => {
  const app = await openApp();
  try {
    showTab(app, "meals");
    app.doc.getElementById("meal-save").click();
    if (app.doc.querySelectorAll("#meal-list .meal").length) throw new Error("an empty meal was saved");
    if (!app.doc.getElementById("meal-error").innerText.trim()) throw new Error("no message for an empty meal");
    addFoodToDraft(app, "", "carb", "10");
    if (app.doc.querySelectorAll("#meal-draft li").length) throw new Error("a food with no name was added");
    addFoodToDraft(app, "Rice", "carb", "-5");
    if (app.doc.querySelectorAll("#meal-draft li").length) throw new Error("a food with negative carbs was added");
    if (!app.doc.getElementById("meal-error").innerText.trim()) throw new Error("no message for bad carbs");
  } finally {
    closeApp(app);
  }
});

// ---------- Log tab cards ----------

const isShown = (node) => node.getClientRects().length > 0;

test("the Log tab shows the day note and workout settings as cards that open their own panels", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const tab = showTab(app, "log");
    const home = doc.getElementById("log-home");
    if (!isShown(home) || !isShown(doc.getElementById("log-form")) || !isShown(doc.getElementById("today-list"))) {
      throw new Error("Add set and Today's workout should stay on the Log tab's first screen");
    }
    const card = (name) => tab.querySelector(`#log-home .dash-card[data-panel="${name}"]`);
    if (!card("daynote") || !card("workoutsettings")) throw new Error("the Log tab is missing its Day note or Workout settings card");
    if (isShown(doc.getElementById("workout-note")) || isShown(doc.getElementById("rest-seconds"))) {
      throw new Error("the note box and the settings should be inside their panels, not stacked under the workout");
    }
    // The note card opens a panel with the note box; typing a note and going back shows it on the card.
    card("daynote").click();
    if (isShown(home) || !isShown(doc.getElementById("panel-daynote")) || !isShown(doc.getElementById("workout-note"))) {
      throw new Error("tapping the Day note card should open the note panel");
    }
    const note = doc.getElementById("workout-note");
    note.value = "Shoulder felt tight";
    note.dispatchEvent(new Event("change", { bubbles: true }));
    doc.querySelector("#panel-daynote .panel-back").click();
    if (!isShown(home) || isShown(doc.getElementById("panel-daynote"))) throw new Error("Back should return to the Log tab's cards");
    if (!card("daynote").textContent.includes("Shoulder felt tight")) throw new Error(`the note card reads "${card("daynote").textContent}"`);
    if (!Object.values(savedData(app).notes).includes("Shoulder felt tight")) throw new Error("the note should be saved");
    // The settings card opens the rest timer and weight suggestion settings.
    card("workoutsettings").click();
    if (!isShown(doc.getElementById("rest-seconds")) || !isShown(doc.getElementById("rep-goal"))) throw new Error("the settings panel should show the rest timer and suggestion settings");
    doc.querySelector("#panel-workoutsettings .panel-back").click();
    if (!isShown(home)) throw new Error("Back should return to the Log tab's cards");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- History tab cards ----------

test("the History tab keeps the calendar and days on top and shows backups as a card that opens its own panel", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    const tab = showTab(app, "history");
    const home = doc.getElementById("history-home");
    if (!isShown(home) || !isShown(doc.getElementById("calendar-grid")) || !isShown(doc.querySelector("#history .day"))) {
      throw new Error("the calendar and the list of days should stay on the History tab's first screen");
    }
    const card = tab.querySelector('#history-home .dash-card[data-panel="backup"]');
    if (!card) throw new Error("the History tab is missing its Backups card");
    if (isShown(doc.getElementById("backup-download"))) throw new Error("the backup buttons should be inside their panel, not stacked under the days");
    card.click();
    if (isShown(home) || !isShown(doc.getElementById("panel-backup")) || !isShown(doc.getElementById("backup-download")) || !isShown(doc.getElementById("backup-file"))) {
      throw new Error("tapping the Backups card should open the backup panel with Download and Restore");
    }
    doc.querySelector("#panel-backup .panel-back").click();
    if (!isShown(home) || isShown(doc.getElementById("panel-backup")) || !isShown(doc.getElementById("calendar-grid"))) {
      throw new Error("Back should return to the calendar and the days");
    }
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Daily carbs goal ----------

test("a carbs goal is checked, and compared with what was eaten as grams left or grams over", () => {
  assertEqual(Logic.goalStatus(null, 51), null, "no goal:");
  assertEqual(Logic.goalStatus(250, 51), { left: 199 }, "under the goal:");
  assertEqual(Logic.goalStatus(250, 250), { left: 0 }, "exactly on the goal:");
  assertEqual(Logic.goalStatus(250, 351), { over: 101 }, "over the goal:");
  assertEqual([0, 1, 250, 2000, 2001, -5, NaN].map((goal) => Logic.validateCarbGoal(goal)), ["error.carbGoal", "", "", "", "error.carbGoal", "error.carbGoal", "error.carbGoal"]);
  assertEqual(Logic.validateCarbGoal(null), "", "no goal is allowed:");
  assertEqual([Logic.sanitizeCarbGoal(250), Logic.sanitizeCarbGoal("250"), Logic.sanitizeCarbGoal(-3), Logic.sanitizeCarbGoal(undefined)], [250, null, null, null]);
});

test("setting a daily carbs goal on the Meals tab shows the grams left, then over, and clearing it removes the goal", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    addFoodToDraft(app, "Rice", "carb", "45");
    addFoodToDraft(app, "Broccoli", "vegetable", "6");
    doc.getElementById("meal-save").click();
    const total = () => doc.getElementById("meal-day-total").innerText;
    doc.getElementById("carb-goal-fold").open = true; // a person opens the fold to set a goal
    const setGoal = (value) => {
      doc.getElementById("carb-goal").value = value;
      doc.getElementById("carb-goal-save").click();
    };
    if (total().includes("left")) throw new Error("with no goal set, the total should not talk about grams left");

    setGoal("250");
    for (const expected of ["51", "250", "199"]) {
      if (!total().includes(expected)) throw new Error(`the total should show ${expected}: "${total()}"`);
    }
    assertEqual(savedData(app).carbGoal, 250, "saved goal:");

    addFoodToDraft(app, "Cake", "carb", "300");
    doc.getElementById("meal-save").click();
    if (!total().includes("101") || !total().includes("over")) throw new Error(`going over the goal should say by how much: "${total()}"`);

    setGoal("-5");
    if (!doc.getElementById("carb-goal-error").innerText.trim()) throw new Error("a negative goal should show a message");
    assertEqual(savedData(app).carbGoal, 250, "a refused goal should not change the saved one:");

    setGoal("");
    assertEqual(savedData(app).carbGoal, null, "cleared goal:");
    if (total().includes("250") || total().includes("over")) throw new Error(`clearing the goal should remove it from the total: "${total()}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Carbs chart ----------

test("carbs per day covers the last 7 or 30 days, oldest first, with zero for days without meals", () => {
  const meal = (id, date, carbs) => ({ id, date, type: "lunch", foods: [{ name: "Rice", category: "carb", carbs }] });
  const meals = [meal("a", "2026-11-02", 51), meal("b", "2026-11-02", 9), meal("c", "2026-10-31", 30), meal("d", "2026-09-01", 99)];
  const week = Logic.nutrientByDay(meals, "2026-11-02", 7, "carbs");
  assertEqual(week.length, 7, "days in a week:");
  assertEqual([week[0].date, week[6].date], ["2026-10-27", "2026-11-02"], "week runs oldest to newest:");
  assertEqual(week.map((day) => day.value), [0, 0, 0, 0, 30, 0, 60], "carbs per day:");
  const month = Logic.nutrientByDay(meals, "2026-11-02", 30, "carbs");
  assertEqual([month.length, month[0].date, month[29].date], [30, "2026-10-04", "2026-11-02"], "30 days across a month change:");
  assertEqual(month.reduce((sum, day) => sum + day.value, 0), 90, "the meal 62 days ago is outside the 30 days:");
});

test("the Meals tab charts carbs per day, can switch between 7 and 30 days, and draws the goal as a line", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    if (doc.querySelector("#carb-chart svg")) throw new Error("with no meals logged, there should be a message instead of a chart");
    if (!doc.getElementById("carb-chart").innerText.trim()) throw new Error("the empty chart needs a message");

    addFoodToDraft(app, "Rice", "carb", "45");
    addFoodToDraft(app, "Broccoli", "vegetable", "6");
    doc.getElementById("meal-save").click();
    const bars = () => [...doc.querySelectorAll("#carb-chart rect.bar")];
    assertEqual(bars().length, 7, "bars for the last 7 days:");
    assertEqual(doc.getElementById("carb-range-7").getAttribute("aria-pressed"), "true", "7 days is the starting choice:");
    const tallest = Math.max(...bars().map((bar) => parseFloat(bar.getAttribute("height"))));
    if (!(tallest > 0)) throw new Error("today's meal should draw a bar with some height");
    assertEqual(bars().filter((bar) => parseFloat(bar.getAttribute("height")) > 0).length, 1, "only today has carbs:");
    if (doc.querySelector("#carb-chart line.goal-line")) throw new Error("no goal is set, so there should be no goal line");

    doc.getElementById("carb-range-30").click();
    assertEqual(bars().length, 30, "bars for the last 30 days:");
    assertEqual([doc.getElementById("carb-range-30").getAttribute("aria-pressed"), doc.getElementById("carb-range-7").getAttribute("aria-pressed")], ["true", "false"]);

    doc.getElementById("carb-goal-fold").open = true;
    doc.getElementById("carb-goal").value = "250";
    doc.getElementById("carb-goal-save").click();
    if (!doc.querySelector("#carb-chart line.goal-line")) throw new Error("with a goal set, the chart should draw a goal line");
    assertEqual(bars().length, 30, "the chosen range survives redrawing:");
    assertEqual(savedData(app).unit, "lb", "the 7/30 buttons must not change the weight unit:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the carbs chart draws the goal in its own colour, and pressing a bar says how many grams were eaten that day", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    addFoodToDraft(app, "Rice", "carb", "45");
    addFoodToDraft(app, "Broccoli", "vegetable", "6");
    doc.getElementById("meal-save").click();
    doc.getElementById("carb-goal-fold").open = true;
    doc.getElementById("carb-goal").value = "250";
    doc.getElementById("carb-goal-save").click();

    // The goal line and its label must not be the same colour as the bars.
    const style = (node) => app.win.getComputedStyle(node);
    const barColour = style(doc.querySelector("#carb-chart rect.bar")).fill;
    const lineColour = style(doc.querySelector("#carb-chart line.goal-line")).stroke;
    const labelColour = style(doc.querySelector("#carb-chart text.goal-label")).fill;
    if (lineColour === barColour) throw new Error(`the goal line is the same colour as the bars (${barColour})`);
    if (labelColour === barColour) throw new Error(`the goal label is the same colour as the bars (${barColour})`);

    // The goal stands out: a thick line, and a label on its own background so bars cannot hide it.
    if (!(parseFloat(style(doc.querySelector("#carb-chart line.goal-line")).strokeWidth) >= 3)) throw new Error("the goal line should be at least 3 thick");
    if (!doc.querySelector("#carb-chart rect.goal-label-bg")) throw new Error("the goal label should sit on its own background");

    // Pressing a bar says that day's carbs. Days without carbs have nothing to press.
    const detail = doc.getElementById("carb-chart-detail");
    if (!detail) throw new Error("the chart needs a place to say what a pressed bar means");
    const hits = [...doc.querySelectorAll("#carb-chart rect.bar-hit")];
    assertEqual(hits.length, 1, "only the day with carbs can be pressed:");
    assertEqual(hits[0].getAttribute("data-date"), Logic.toDateString(new Date()), "the pressable day is today:");
    hits[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    if (!detail.innerText.includes("51")) throw new Error(`pressing today's bar should say 51 g: "${detail.innerText}"`);
    if (!doc.querySelector("#carb-chart rect.bar.selected")) throw new Error("the pressed bar should look selected");
    // Changing the span clears the old pick, since its bar may not be there any more.
    doc.getElementById("carb-range-30").click();
    if (detail.innerText.trim() !== "") throw new Error(`the pressed bar's text should go when the span changes: "${detail.innerText}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("protein and calories per day count only their own field, and a day with none entered is empty, not zero", () => {
  const meals = [
    { id: "a", date: "2026-11-02", type: "lunch", foods: [{ name: "Chicken", category: "protein", carbs: 0, calories: 165, protein: 31 }, { name: "Rice", category: "carb", carbs: 45 }] },
    { id: "b", date: "2026-11-01", type: "lunch", foods: [{ name: "Rice", category: "carb", carbs: 45 }] },
  ];
  const values = (nutrient) => Logic.nutrientByDay(meals, "2026-11-02", 3, nutrient).map((day) => day.value);
  assertEqual(values("carbs"), [0, 45, 45], "carbs, which every food has:");
  assertEqual(values("protein"), [null, null, 31], "protein: the rice-only day was never counted:");
  assertEqual(values("calories"), [null, null, 165], "calories:");
});

test("the Meals chart switches between carbs, protein and calories, and switching back leaves the carbs chart as it was", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    addFoodToDraft(app, "Chicken", "protein", "0", "165", "31");
    addFoodToDraft(app, "Rice", "carb", "45", "205", "4");
    doc.getElementById("meal-save").click();
    doc.getElementById("carb-goal-fold").open = true;
    doc.getElementById("carb-goal").value = "250";
    doc.getElementById("carb-goal-save").click();
    const heading = () => doc.getElementById("carb-chart-heading").innerText;
    const pressToday = () => doc.querySelector("#carb-chart rect.bar-hit").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const detail = () => doc.getElementById("carb-chart-detail").innerText;
    assertEqual(doc.getElementById("chart-nutrient-carbs").getAttribute("aria-pressed"), "true", "carbs is the starting choice:");

    doc.getElementById("chart-nutrient-protein").click();
    if (!heading().includes("Protein")) throw new Error(`the heading should say protein: "${heading()}"`);
    pressToday();
    if (!detail().includes("35 g of protein")) throw new Error(`pressing today's bar should say 35 g of protein: "${detail()}"`);
    // The test data has a Plan, so the line is the Plan's protein target, never the 250 g carbs goal.
    const goalLabel = () => doc.querySelector("#carb-chart text.goal-label").textContent;
    if (goalLabel().includes("250")) throw new Error("the carbs goal must not be drawn on the protein chart");
    if (!goalLabel().includes(` ${Logic.calorieTarget(savedData(app).diet, "male", Logic.latestBodyweight(savedData(app).bodyweights)).protein} g`)) {
      throw new Error(`the protein chart's line should be the Plan's protein target: "${goalLabel()}"`);
    }

    doc.getElementById("chart-nutrient-calories").click();
    pressToday();
    if (!detail().includes("370 kcal")) throw new Error(`pressing today's bar should say 370 kcal: "${detail()}"`);

    doc.getElementById("chart-nutrient-carbs").click();
    if (!heading().includes("Carbs")) throw new Error(`the heading should say carbs again: "${heading()}"`);
    if (!doc.querySelector("#carb-chart line.goal-line")) throw new Error("the carbs goal line should be back");
    pressToday();
    if (!detail().includes("45 g of carbs")) throw new Error(`pressing today's bar should say 45 g of carbs: "${detail()}"`);
    assertEqual(savedData(app).carbGoal, 250, "switching the chart must not change the carbs goal:");
    doc.getElementById("carb-range-30").click();
    assertEqual(doc.querySelectorAll("#carb-chart rect.bar").length, 30, "the 7/30 buttons still work after switching:");
    assertEqual(doc.getElementById("chart-nutrient-carbs").getAttribute("aria-pressed"), "true", "the 7/30 buttons must not change the nutrient:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a meal logged without protein shows a message on the protein chart instead of a zero bar", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    addFoodToDraft(app, "Rice", "carb", "45");
    doc.getElementById("meal-save").click();
    doc.getElementById("chart-nutrient-protein").click();
    if (doc.querySelector("#carb-chart svg")) throw new Error("no protein was entered, so there should be no protein chart");
    if (!doc.getElementById("carb-chart").innerText.includes("protein")) throw new Error("the message should say no protein was entered");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Copying the day before ----------

test("copying a day's meals gives new meals on the other day with the same foods, and leaves the originals alone", () => {
  assertEqual(Logic.dayBefore("2026-03-01"), "2026-02-28", "the day before a month start:");
  assertEqual(Logic.dayBefore("2027-01-01"), "2026-12-31", "the day before a year start:");
  const meals = [
    { id: "a", date: "2026-11-01", type: "lunch", foods: [{ name: "Rice", category: "carb", carbs: 45, calories: 205 }] },
    { id: "b", date: "2026-11-01", type: "dinner", foods: [{ name: "Beef", category: "protein", carbs: 0, protein: 26 }] },
    { id: "c", date: "2026-10-31", type: "lunch", foods: [{ name: "Pasta", category: "carb", carbs: 60 }] },
  ];
  const copies = Logic.copyMealsToDay(meals, "2026-11-01", "2026-11-02", "x");
  assertEqual(copies.map((meal) => [meal.date, meal.type, meal.foods[0].name]), [["2026-11-02", "lunch", "Rice"], ["2026-11-02", "dinner", "Beef"]], "copied meals:");
  assertEqual(new Set([...meals, ...copies].map((meal) => meal.id)).size, 5, "every meal has its own id:");
  copies[0].foods[0].carbs = 1;
  assertEqual(meals[0].foods[0].carbs, 45, "changing a copy must not change the original:");
  assertEqual(Logic.copyMealsToDay(meals, "2026-09-01", "2026-11-02", "x"), [], "a day with no meals copies nothing:");
});

test("the Meals tab copies the day before into the chosen day, keeps meals already there, and says so when there is nothing to copy", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    const todayDate = Logic.toDateString(new Date());
    const lastNight = Logic.dayBefore(todayDate);
    const chooseDay = (date) => {
      doc.getElementById("meal-date").value = date;
      doc.getElementById("meal-date").dispatchEvent(new Event("change", { bubbles: true }));
    };
    const mealCount = () => doc.querySelectorAll("#meal-list .meal").length;
    const copyButton = doc.getElementById("meal-copy-previous");
    const toast = () => doc.getElementById("toast").innerText;
    if (!copyButton.innerText.trim()) throw new Error("the copy button needs a label");

    // Nothing was logged the day before: pressing the button says so and adds nothing.
    copyButton.click();
    assertEqual(mealCount(), 0, "nothing to copy, nothing added:");
    if (!toast().includes("nothing to copy")) throw new Error(`the empty case should say so: "${toast()}"`);

    // Log two meals for the day before, then go back to today with one meal already there.
    chooseDay(lastNight);
    addFoodToDraft(app, "Oats", "carb", "54", "300", "10");
    doc.getElementById("meal-save").click();
    doc.getElementById("meal-type").value = "dinner";
    addFoodToDraft(app, "Salmon", "protein", "0", "280", "25");
    doc.getElementById("meal-save").click();
    chooseDay(todayDate);
    addFoodToDraft(app, "Toast", "carb", "20");
    doc.getElementById("meal-save").click();
    assertEqual(mealCount(), 1, "today starts with its own meal:");

    copyButton.click();
    assertEqual(mealCount(), 3, "today keeps its own meal and gains the two copies:");
    expandMeals(doc);
    const text = doc.getElementById("meal-list").innerText;
    for (const expected of ["Toast", "Oats", "Salmon"]) if (!text.includes(expected)) throw new Error(`today's list should show ${expected}`);
    if (!doc.getElementById("meal-day-total").innerText.includes("74")) throw new Error("today's carbs should be 20 + 54 = 74 g");
    const saved = savedData(app).meals;
    assertEqual(saved.filter((meal) => meal.date === lastNight).length, 2, "the day before is unchanged:");
    assertEqual(new Set(saved.map((meal) => meal.id)).size, saved.length, "every saved meal has its own id:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Favorite meals ----------

test("a favorite meal keeps its foods under a name, replaces one with the same name, and comes back as a new meal on any day", () => {
  const meal = { id: "m1", date: "2026-11-01", type: "breakfast", foods: [{ name: "Oats", category: "carb", carbs: 54, calories: 300 }, { name: "Eggs", category: "protein", carbs: 1, protein: 12 }] };
  assertEqual(Logic.defaultFavoriteName(meal), "Oats, Eggs", "suggested name:");
  const once = Logic.saveFavoriteMeal([], "  My usual ", meal, "f1");
  assertEqual([once.length, once[0].name, once[0].type, once[0].foods.length], [1, "My usual", "breakfast", 2], "saved favorite:");
  const twice = Logic.saveFavoriteMeal(once, "my USUAL", { ...meal, type: "snack" }, "f2");
  assertEqual(twice.map((favorite) => [favorite.id, favorite.type]), [["f2", "snack"]], "the same name replaces the old favorite:");
  assertEqual(Logic.saveFavoriteMeal([], "x".repeat(100), meal, "f3")[0].name.length, 40, "a long name is cut to 40:");
  const added = Logic.mealFromFavorite(once[0], "2026-11-05", "new-id");
  assertEqual([added.id, added.date, added.type, added.foods.map((food) => food.name)], ["new-id", "2026-11-05", "breakfast", ["Oats", "Eggs"]], "meal from a favorite:");
  added.foods[0].carbs = 1;
  assertEqual(once[0].foods[0].carbs, 54, "changing the new meal must not change the favorite:");
});

test("saved favorites are checked on load and merged from a backup by name, keeping this device's own", () => {
  const good = { id: "f1", name: "Usual", type: "lunch", foods: [{ name: "Rice", category: "carb", carbs: 45 }] };
  const loaded = Logic.sanitizeFavoriteMeals([good, { ...good, id: "f2", name: " " }, { ...good, id: "f3", type: "brunch" }, { ...good, id: "f4", foods: [] }, null, "x"]);
  assertEqual(loaded.map((favorite) => favorite.id), ["f1"], "only the valid favorite is kept:");
  assertEqual(Logic.sanitizeFavoriteMeals(undefined), [], "old saved data without favorites:");
  const mine = { ...emptyData(), favoriteMeals: [good] };
  const theirs = { ...emptyData(), favoriteMeals: [{ ...good, id: "g1", type: "dinner" }, { ...good, id: "g2", name: "Other" }] };
  const merged = Logic.mergeBackup(mine, theirs).data.favoriteMeals;
  assertEqual(merged.map((favorite) => [favorite.name, favorite.type]), [["Usual", "lunch"], ["Other", "lunch"]], "merged favorites:");
});

test("on the Meals tab a meal can be saved as a favorite, added to another day in one tap, and removed without touching logged meals", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    const todayDate = Logic.toDateString(new Date());
    const tomorrow = Logic.toDateString(new Date(Date.now() + 86400000));
    const chooseDay = (date) => {
      doc.getElementById("meal-date").value = date;
      doc.getElementById("meal-date").dispatchEvent(new Event("change", { bubbles: true }));
    };
    const mealCount = () => doc.querySelectorAll("#meal-list .meal").length;
    if (!doc.getElementById("favorite-meals").classList.contains("hidden")) throw new Error("with no favorites, the favorites list should be hidden");

    addFoodToDraft(app, "Oats", "carb", "54", "300", "10");
    addFoodToDraft(app, "Eggs", "protein", "1", "140", "12");
    doc.getElementById("meal-save").click();
    app.win.prompt = () => "My usual breakfast";
    doc.querySelector("#meal-list .meal-favorite").click();
    if (doc.getElementById("favorite-meals").classList.contains("hidden")) throw new Error("the favorite should now be listed");
    const favoriteText = doc.getElementById("favorite-list").innerText;
    for (const expected of ["My usual breakfast", "Oats", "Eggs"]) if (!favoriteText.includes(expected)) throw new Error(`the favorite should show ${expected}`);
    assertEqual(savedData(app).favoriteMeals.length, 1, "the favorite is saved:");

    // A cancelled name saves nothing.
    app.win.prompt = () => null;
    doc.querySelector("#meal-list .meal-favorite").click();
    assertEqual(savedData(app).favoriteMeals.length, 1, "cancelling the name adds no favorite:");

    chooseDay(tomorrow);
    assertEqual(mealCount(), 0, "tomorrow starts empty:");
    doc.querySelector("#favorite-list .meal-edit").click();
    assertEqual(mealCount(), 1, "one tap adds the favorite to the chosen day:");
    if (!doc.getElementById("meal-day-total").innerText.includes("55")) throw new Error("tomorrow's carbs should be 54 + 1 = 55 g");
    assertEqual(savedData(app).meals.filter((meal) => meal.date === todayDate).length, 1, "today's meal is unchanged:");

    app.win.confirm = () => true;
    doc.querySelector("#favorite-list .meal-actions button:last-child").click();
    if (!doc.getElementById("favorite-meals").classList.contains("hidden")) throw new Error("the removed favorite should be gone");
    assertEqual(savedData(app).meals.length, 2, "removing a favorite keeps the meals already logged:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Water ----------

test("water counts whole glasses per day, never below 0 or above 30, and a goal must be a whole number of glasses", () => {
  let water = Logic.changeWater({}, "2026-11-01", 1);
  water = Logic.changeWater(Logic.changeWater(water, "2026-11-01", 1), "2026-11-02", 1);
  assertEqual(water, { "2026-11-01": 2, "2026-11-02": 1 }, "glasses on two days:");
  assertEqual(Logic.changeWater(water, "2026-11-02", -1), { "2026-11-01": 2 }, "a day at 0 is left out:");
  assertEqual(Logic.changeWater({}, "2026-11-01", -1), {}, "taking from an empty day changes nothing:");
  assertEqual(Logic.changeWater({ "2026-11-01": 30 }, "2026-11-01", 1), { "2026-11-01": 30 }, "30 is the most:");
  assertEqual(Logic.sanitizeWater({ "2026-11-01": 3, "bad": 2, "2026-11-02": -1, "2026-11-03": 2.5, "2026-11-04": 31 }), { "2026-11-01": 3 }, "only valid days load:");
  assertEqual([Logic.sanitizeWater(undefined), Logic.sanitizeWater([1])], [{}, {}], "old saved data without water:");
  assertEqual([0, 1, 8, 30, 31, 2.5, -1, NaN].map((goal) => Logic.validateWaterGoal(goal)), ["error.waterGoal", "", "", "", "error.waterGoal", "error.waterGoal", "error.waterGoal", "error.waterGoal"]);
  assertEqual([Logic.validateWaterGoal(null), Logic.sanitizeWaterGoal(8), Logic.sanitizeWaterGoal("8"), Logic.sanitizeWaterGoal(99)], ["", 8, null, null]);
  const merged = Logic.mergeBackup({ ...emptyData(), water: { "2026-11-01": 2 } }, { ...emptyData(), water: { "2026-11-01": 9, "2026-11-02": 4 } }).data.water;
  assertEqual(merged, { "2026-11-01": 2, "2026-11-02": 4 }, "a backup adds days this device lacks and keeps this device's own:");
});

test("the Meals tab counts glasses of water for the chosen day, shows the goal, and keeps each day separate", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    const todayDate = Logic.toDateString(new Date());
    const tomorrow = Logic.toDateString(new Date(Date.now() + 86400000));
    const count = () => doc.getElementById("water-count").innerText;
    if (!count().includes("0")) throw new Error(`a new day starts at 0: "${count()}"`);
    if (!doc.getElementById("water-minus").disabled) throw new Error("there is nothing to take away at 0");

    doc.getElementById("water-plus").click();
    doc.getElementById("water-plus").click();
    if (!count().includes("2")) throw new Error(`two taps should say 2: "${count()}"`);
    assertEqual(savedData(app).water[todayDate], 2, "saved for today:");

    doc.getElementById("water-goal-fold").open = true;
    doc.getElementById("water-goal").value = "8";
    doc.getElementById("water-goal-save").click();
    if (!count().includes("2 of 8")) throw new Error(`with a goal it should say 2 of 8: "${count()}"`);
    assertEqual(savedData(app).waterGoal, 8, "goal saved:");
    doc.getElementById("water-goal").value = "2.5";
    doc.getElementById("water-goal-save").click();
    if (!doc.getElementById("water-goal-error").innerText.trim()) throw new Error("a goal that is not a whole number needs a message");
    assertEqual(savedData(app).waterGoal, 8, "a refused goal keeps the saved one:");

    doc.getElementById("meal-date").value = tomorrow;
    doc.getElementById("meal-date").dispatchEvent(new Event("change", { bubbles: true }));
    if (!count().includes("0 of 8")) throw new Error(`tomorrow starts at 0: "${count()}"`);
    doc.getElementById("water-plus").click();
    doc.getElementById("water-minus").click();
    doc.getElementById("water-minus").click();
    if (!count().includes("0 of 8")) throw new Error(`taking away at 0 stays at 0: "${count()}"`);
    assertEqual(savedData(app).water[todayDate], 2, "today is unchanged by tomorrow's taps:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Days on target ----------

test("a day is on target when its calories are within 10% of the target, either side, and a day with none entered is not", () => {
  const days = [2200, 2000, 1800, 1799, 2201, 2400, null, 0].map((value, index) => ({ date: `2026-11-0${index + 1}`, value }));
  assertEqual(Logic.daysOnTarget(days, 2000), 3, "exactly 10% over, exact and exactly 10% under count; just outside, far outside, none and 0 do not:");
  assertEqual(Logic.daysOnTarget([], 2000), 0, "no days:");
});

test("under the calories chart, a line says how many of the days shown were on the Plan's calorie target", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    const data = savedData(app);
    const plan = Logic.calorieTarget(data.diet, data.sex, Logic.latestBodyweight(data.bodyweights));
    const line = () => doc.getElementById("carb-chart-target");
    if (!plan) throw new Error("the test data should have a Plan");

    doc.getElementById("chart-nutrient-calories").click();
    if (!line().classList.contains("hidden")) throw new Error("with no calories logged there is nothing to count");

    addFoodToDraft(app, "Dinner", "other", "0", String(plan.target), "");
    doc.getElementById("meal-save").click();
    if (line().classList.contains("hidden")) throw new Error("a day with calories should show the line");
    if (!line().innerText.includes("1 of the last 7 days")) throw new Error(`today is on target: "${line().innerText}"`);
    doc.getElementById("carb-range-30").click();
    if (!line().innerText.includes("1 of the last 30 days")) throw new Error(`the 30 day range should say so: "${line().innerText}"`);

    doc.getElementById("chart-nutrient-protein").click();
    if (!line().classList.contains("hidden")) throw new Error("no protein was entered, so the protein chart has nothing to count");
    doc.getElementById("chart-nutrient-calories").click();

    addFoodToDraft(app, "Feast", "other", "0", String(plan.target));
    doc.getElementById("meal-save").click();
    if (!line().innerText.includes("0 of the last 30 days")) throw new Error(`a day at double the target is not on target: "${line().innerText}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the on-target line also works on the carbs and protein charts, against their own goals, and fat has none", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    const data = savedData(app);
    const plan = Logic.calorieTarget(data.diet, data.sex, Logic.latestBodyweight(data.bodyweights));
    const line = () => doc.getElementById("carb-chart-target");
    addFoodToDraft(app, "Rice", "carb", "250", "", String(plan.protein), "20");
    doc.getElementById("meal-save").click();

    doc.getElementById("chart-nutrient-carbs").click();
    if (!line().classList.contains("hidden")) throw new Error("with no carbs goal set there is nothing to compare against");
    doc.getElementById("carb-goal-fold").open = true;
    doc.getElementById("carb-goal").value = "250";
    doc.getElementById("carb-goal-save").click();
    if (!line().innerText.includes("1 of the last 7 days") || !line().innerText.includes("250 g")) throw new Error(`carbs: "${line().innerText}"`);

    doc.getElementById("chart-nutrient-protein").click();
    if (!line().innerText.includes("1 of the last 7 days") || !line().innerText.includes(`${plan.protein} g`)) throw new Error(`protein: "${line().innerText}"`);

    doc.getElementById("chart-nutrient-fat").click();
    if (!line().classList.contains("hidden")) throw new Error("fat has no goal, so the line should be hidden");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a protein goal of your own is checked, and replaces the Plan's protein target on the Meals tab until you clear it", async () => {
  assertEqual([0, 1, 150, 500, 501, -5, NaN].map((goal) => Logic.validateProteinGoal(goal)), ["error.proteinGoal", "", "", "", "error.proteinGoal", "error.proteinGoal", "error.proteinGoal"]);
  assertEqual([Logic.validateProteinGoal(null), Logic.sanitizeProteinGoal(150), Logic.sanitizeProteinGoal("150"), Logic.sanitizeProteinGoal(-3), Logic.sanitizeProteinGoal(undefined)], ["", 150, null, null, null]);
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    const data = savedData(app);
    const plan = Logic.calorieTarget(data.diet, data.sex, Logic.latestBodyweight(data.bodyweights));
    const dayText = () => doc.getElementById("meal-day-nutrition").innerText;
    addFoodToDraft(app, "Chicken", "protein", "0", "165", "31");
    doc.getElementById("meal-save").click();
    if (!dayText().includes(`of ${plan.protein} g`)) throw new Error(`without a goal of your own the Plan's ${plan.protein} g applies: "${dayText()}"`);
    if (!doc.getElementById("protein-goal").placeholder.includes(String(plan.protein))) throw new Error("the box should show the Plan's number as its placeholder");

    doc.getElementById("protein-goal-fold").open = true;
    doc.getElementById("protein-goal").value = "200";
    doc.getElementById("protein-goal-save").click();
    if (!dayText().includes("of 200 g")) throw new Error(`the day should compare with 200 g: "${dayText()}"`);
    assertEqual(savedData(app).proteinGoal, 200, "saved goal:");
    doc.getElementById("chart-nutrient-protein").click();
    if (!doc.querySelector("#carb-chart text.goal-label").textContent.includes("200")) throw new Error("the protein chart's goal line should be 200 g");
    assertEqual(savedData(app).carbGoal ?? null, null, "the protein goal must not touch the carbs goal:");

    doc.getElementById("protein-goal").value = "9000";
    doc.getElementById("protein-goal-save").click();
    if (!doc.getElementById("protein-goal-error").innerText.trim()) throw new Error("an impossible goal needs a message");
    assertEqual(savedData(app).proteinGoal, 200, "a refused goal keeps the saved one:");

    doc.getElementById("protein-goal").value = "";
    doc.getElementById("protein-goal-save").click();
    if (!dayText().includes(`of ${plan.protein} g`)) throw new Error(`clearing the goal goes back to the Plan's: "${dayText()}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the average calories over a stretch of days counts only days with calories entered, and is null when there are none", () => {
  const meal = (id, date, calories) => ({ id, date, type: "lunch", foods: [{ name: "Food", category: "other", carbs: 0, ...(calories === null ? {} : { calories }) }] });
  const meals = [meal("a", "2026-11-01", 2000), meal("b", "2026-11-01", 500), meal("c", "2026-11-03", 3000), meal("d", "2026-11-02", null), meal("e", "2026-10-30", 9999)];
  assertEqual(Logic.averageCalories(meals, "2026-11-01", "2026-11-04"), { average: 2750, days: 2 }, "2,500 on the 1st and 3,000 on the 3rd; the 2nd had no calories, the 30th is outside:");
  assertEqual(Logic.averageCalories(meals, "2026-11-04", "2026-11-06"), null, "no calories in the stretch:");
  const trend = Logic.weightTrend([{ date: "2026-10-01", weight: 180 }, { date: "2026-10-08", weight: 181 }, { date: "2026-10-15", weight: 182 }], "2026-10-20");
  assertEqual([trend.from, trend.to], ["2026-10-01", "2026-10-15"], "the trend says which days it covers:");
});

test("the Weekly check says how much you ate over the same days as the weight change, or why it cannot", async () => {
  const daysAgo = (count) => Logic.toDateString(new Date(Date.now() - count * 86400000));
  const weighIns = [14, 7, 0].map((count, index) => ({ date: daysAgo(count), weight: 180 + index }));
  const app = await openApp({ data: { ...screenTestData(), bodyweights: weighIns } });
  try {
    const doc = app.doc;
    const check = () => doc.getElementById("diet-check").innerText;
    showTab(app, "weight");
    if (!check().includes("is changing by")) throw new Error(`the test data should have a weight trend: "${check()}"`);
    if (!check().includes("No calories were logged")) throw new Error(`with no calories it should say so: "${check()}"`);

    showTab(app, "meals");
    addFoodToDraft(app, "Dinner", "other", "0", "2000", "");
    doc.getElementById("meal-save").click();
    showTab(app, "weight");
    if (!check().includes("about 2,000 kcal a day") || !check().includes("days with calories logged: 1")) throw new Error(`it should say 2,000 kcal from 1 day: "${check()}"`);
    if (!check().includes("your target is")) throw new Error(`with a Plan it should say the target: "${check()}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a meal note is trimmed and cut to 200 characters, kept through editing, dropped when emptied, and carried by copies", () => {
  assertEqual([Logic.cleanMealNote("  Ate out  "), Logic.cleanMealNote("x".repeat(300)).length, Logic.cleanMealNote("   "), Logic.cleanMealNote(undefined)], ["Ate out", 200, "", ""]);
  const foods = [{ name: "Rice", category: "carb", carbs: 45 }];
  const meals = [{ id: "a", date: "2026-11-01", type: "lunch", foods, note: "Ate out" }, { id: "b", date: "2026-11-01", type: "dinner", foods }];
  assertEqual(Logic.replaceMeal(meals, "a", { type: "lunch", foods, note: " Home " })[0].note, "Home", "a changed note:");
  assertEqual("note" in Logic.replaceMeal(meals, "a", { type: "lunch", foods, note: "" })[0], false, "an emptied note is not kept:");
  assertEqual(Logic.replaceMeal(meals, "b", { type: "dinner", foods, note: "Late" })[1].note, "Late", "a note added to a meal without one:");
  assertEqual(Logic.sanitizeMeals(meals).map((meal) => meal.note), ["Ate out", undefined], "notes survive loading:");
  assertEqual(Logic.sanitizeMeals([{ ...meals[0], note: 5 }])[0].note, undefined, "a note that is not text is dropped:");
  assertEqual(Logic.copyMealsToDay(meals, "2026-11-01", "2026-11-02", "x").map((meal) => meal.note), ["Ate out", undefined], "copying a day copies its notes:");
});

test("on the Meals tab a note can be written on a meal, shows on its card, comes back when editing, and can be removed", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    addFoodToDraft(app, "Rice", "carb", "45");
    doc.getElementById("meal-note").value = "Ate out, guessed the portions";
    doc.getElementById("meal-save").click();
    expandMeals(doc);
    if (!doc.querySelector("#meal-list .meal-note")?.innerText.includes("Ate out")) throw new Error("the meal card should show its note");
    assertEqual(doc.getElementById("meal-note").value, "", "the note box is empty for the next meal:");

    doc.querySelector("#meal-list .meal-edit").click();
    assertEqual(doc.getElementById("meal-note").value, "Ate out, guessed the portions", "editing brings the note back:");
    doc.getElementById("meal-note").value = "Cooked at home";
    doc.getElementById("meal-save").click();
    if (!doc.querySelector("#meal-list .meal-note").innerText.includes("Cooked at home")) throw new Error("the changed note should show");
    assertEqual(savedData(app).meals.length, 1, "editing keeps one meal:");

    doc.querySelector("#meal-list .meal-edit").click();
    doc.getElementById("meal-note").value = "";
    doc.getElementById("meal-save").click();
    if (doc.querySelector("#meal-list .meal-note")) throw new Error("an emptied note should not show");
    assertEqual("note" in savedData(app).meals[0], false, "an emptied note is not saved:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a saved meal shows one line until it is tapped, then its foods and buttons, and stays open while the list is redrawn", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    addFoodToDraft(app, "Oats", "carb", "54", "300", "10");
    addFoodToDraft(app, "Eggs", "protein", "1", "140", "12");
    doc.getElementById("meal-save").click();
    const toggle = () => doc.querySelector("#meal-list .meal-toggle");
    const card = () => doc.querySelector("#meal-list .meal");
    assertEqual(toggle().getAttribute("aria-expanded"), "false", "a new meal starts closed:");
    if (!toggle().innerText.includes("440 kcal") || !toggle().innerText.includes("55 g carbs")) throw new Error(`the one line should give calories and carbs: "${toggle().innerText}"`);
    if (card().innerText.includes("Oats")) throw new Error("a closed meal should not list its foods");
    if (card().innerText.includes("Edit")) throw new Error("a closed meal should not show its buttons");

    toggle().click();
    assertEqual(toggle().getAttribute("aria-expanded"), "true", "tapping opens it:");
    for (const expected of ["Oats", "Eggs", "10 g protein", "Edit", "Delete", "Save as favorite"]) if (!card().innerText.includes(expected)) throw new Error(`an open meal should show "${expected}": ${card().innerText}`);

    addFoodToDraft(app, "Toast", "carb", "20");
    doc.getElementById("meal-save").click();
    const cards = [...doc.querySelectorAll("#meal-list .meal")];
    assertEqual(cards.map((meal) => meal.classList.contains("expanded")), [true, false], "the open meal stays open and the new one starts closed:");
    toggle().click();
    assertEqual(toggle().getAttribute("aria-expanded"), "false", "tapping again closes it:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the sample data covers two weeks of meals with notes, fat and a gap, plus water, favorites, a Plan and goals, and removing it undoes only what it filled in", async () => {
  const app = await openApp({ brandNew: true });
  try {
    const doc = app.doc;
    app.win.confirm = () => true;
    doc.getElementById("display-toggle").click();
    doc.getElementById("sample-load").click();
    let data = savedData(app);
    const days = new Set(data.meals.map((meal) => meal.date));
    if (days.size < 10) throw new Error(`the sample should log meals on at least 10 days, but has ${days.size}`);
    const foods = data.meals.flatMap((meal) => meal.foods);
    if (!data.meals.some((meal) => meal.note)) throw new Error("the sample should include a meal with a note");
    if (!foods.some((food) => typeof food.fat === "number")) throw new Error("the sample should include foods with fat");
    if (!foods.some((food) => food.calories === undefined)) throw new Error("the sample should include a food logged without calories");
    if (!data.meals.some((meal) => meal.type === "snack")) throw new Error("the sample should include snacks");
    if (data.favoriteMeals.length < 2) throw new Error(`the sample should include favorite meals, but has ${data.favoriteMeals.length}`);
    if (Object.keys(data.water).length < 7) throw new Error("the sample should count water on at least 7 days");
    if (!(data.diet.age && data.diet.heightCm && data.sex)) throw new Error("the sample should fill in the Plan when it is empty");
    assertEqual([typeof data.carbGoal, data.waterGoal], ["number", 8], "the sample's goals:");
    const todayText = Logic.toDateString(new Date());
    if (!data.meals.some((meal) => meal.date === todayText)) throw new Error("the sample should have meals today");
    if (Logic.weightTrend(data.bodyweights, todayText) === null) throw new Error("the sample's weigh-ins should be enough for a trend");
    for (const meal of data.meals) {
      if (Logic.sanitizeMeals([meal]).length !== 1) throw new Error(`a sample meal would not survive loading: ${JSON.stringify(meal)}`);
    }
    assertEqual(Logic.sanitizeFavoriteMeals(data.favoriteMeals).length, data.favoriteMeals.length, "sample favorites are valid:");

    doc.getElementById("sample-remove").click();
    data = savedData(app);
    assertEqual([data.meals.length, data.favoriteMeals.length, Object.keys(data.water).length], [0, 0, 0], "meals, favorites and water are gone:");
    assertEqual([data.carbGoal, data.waterGoal, data.sex, data.diet.age], [null, null, "", null], "the goals and Plan the sample filled in are cleared:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("loading the sample leaves your own Plan, goals and water counts alone, and removing it keeps them", async () => {
  const todayText = Logic.toDateString(new Date());
  const mine = { ...screenTestData(), carbGoal: 180, waterGoal: 12, water: { [todayText]: 2 } };
  const app = await openApp({ data: mine });
  try {
    const doc = app.doc;
    app.win.confirm = () => true;
    doc.getElementById("display-toggle").click();
    doc.getElementById("sample-load").click();
    let data = savedData(app);
    assertEqual([data.carbGoal, data.waterGoal, data.diet.age, data.sex], [180, 12, 30, "male"], "your goals and Plan are untouched:");
    assertEqual(data.water[todayText], 2, "the day you counted keeps your count:");
    if (Object.keys(data.water).length < 7) throw new Error("the other sample water days should still be added");

    doc.getElementById("sample-remove").click();
    data = savedData(app);
    assertEqual([data.carbGoal, data.waterGoal, data.diet.age, data.sex], [180, 12, 30, "male"], "removing keeps your goals and Plan:");
    assertEqual(data.water, { [todayText]: 2 }, "removing keeps only your own water count:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("the Meals tab has a month calendar: days with meals are marked, tapping a day shows that day's meals, and Today comes back", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    const todayDate = Logic.toDateString(new Date());
    const dayBeforeDate = Logic.dayBefore(todayDate);
    const cell = (date) => doc.querySelector(`#meal-calendar-grid button[data-date="${date}"]`);
    const heading = () => doc.getElementById("meal-day-heading").innerText;
    const mealCount = () => doc.querySelectorAll("#meal-list .meal").length;

    if (!cell(todayDate)?.classList.contains("selected")) throw new Error("today should start picked");
    assertEqual(cell(todayDate).getAttribute("aria-pressed"), "true", "today is marked as pressed:");
    if (cell(todayDate).classList.contains("has-meals")) throw new Error("a day with no meals should not be marked");
    if (!doc.getElementById("meal-calendar-today").classList.contains("hidden")) throw new Error("Today needs no button while today is picked");

    addFoodToDraft(app, "Toast", "carb", "20");
    doc.getElementById("meal-save").click();
    if (!cell(todayDate).classList.contains("has-meals")) throw new Error("saving a meal should mark its day");
    assertEqual(mealCount(), 1, "today has its meal:");

    // Go to the day before (it may be in the previous month), log a different meal there.
    if (!cell(dayBeforeDate)) doc.getElementById("meal-calendar-prev").click();
    cell(dayBeforeDate).click();
    assertEqual(mealCount(), 0, "the day before starts empty:");
    if (!cell(dayBeforeDate).classList.contains("selected") || cell(todayDate)?.classList.contains("selected")) throw new Error("the ring should move to the day tapped");
    if (doc.getElementById("meal-calendar-today").classList.contains("hidden")) throw new Error("Today should offer a way back when another day is picked");
    addFoodToDraft(app, "Oats", "carb", "54");
    doc.getElementById("meal-save").click();
    if (!doc.getElementById("meal-list").innerText.includes("54 g carbs") && !doc.getElementById("meal-day-total").innerText.includes("54")) throw new Error("that day should show its own meal");
    assertEqual(savedData(app).meals.map((meal) => meal.date).sort(), [dayBeforeDate, todayDate].sort(), "each meal is saved on its own day:");

    doc.getElementById("meal-calendar-today").click();
    assertEqual(mealCount(), 1, "Today shows today's meal again:");
    if (!doc.getElementById("meal-day-total").innerText.includes("20")) throw new Error("today's carbs should be 20 g");
    if (!heading().trim()) throw new Error("the picked day needs a heading");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Fat ----------

test("fat is an optional food number: checked, kept only when entered, and totalled per meal and per day", () => {
  assertEqual([Logic.validateFood({ name: "Oil", carbs: 0, fat: 14 }), Logic.validateFood({ name: "Oil", carbs: 0, fat: -1 }), Logic.validateFood({ name: "Oil", carbs: 0, fat: 501 })], ["", "error.foodFat", "error.foodFat"]);
  assertEqual(Logic.foodFields({ name: "Rice", category: "carb", carbs: 45, fat: null }), { name: "Rice", category: "carb", carbs: 45 }, "blank fat is not saved:");
  assertEqual(Logic.foodFields({ name: "Oil", category: "fat", carbs: 0, fat: 14 }).fat, 14, "entered fat is saved:");
  const meals = [
    { id: "a", date: "2026-11-02", type: "lunch", foods: [{ name: "Oil", category: "fat", carbs: 0, fat: 14 }, { name: "Rice", category: "carb", carbs: 45 }] },
    { id: "b", date: "2026-11-02", type: "dinner", foods: [{ name: "Salmon", category: "protein", carbs: 0, fat: 17.5 }] },
    { id: "c", date: "2026-11-01", type: "lunch", foods: [{ name: "Rice", category: "carb", carbs: 45 }] },
  ];
  assertEqual([Logic.mealFat(meals[0]), Logic.dayFat(meals, "2026-11-02"), Logic.dayFat(meals, "2026-11-01")], [14, 31.5, null], "meal and day fat, null when none was entered:");
  assertEqual(Logic.nutrientByDay(meals, "2026-11-02", 2, "fat").map((day) => day.value), [null, 31.5], "fat per day:");
  assertEqual(Logic.sanitizeMeals([{ ...meals[0], foods: [{ name: "Oil", category: "fat", carbs: 0, fat: "lots" }] }]), [], "a saved food with a bad fat is dropped:");
  assertEqual(Logic.macroSplit(50, 25, 500, 10), { carbs: 40, protein: 20, fat: 18, other: 22 }, "split with fat (9 calories a gram):");
  assertEqual(Logic.macroSplit(50, 25, 500), { carbs: 40, protein: 20, other: 40 }, "split without fat is as before:");
  const odd = Logic.macroSplit(33, 33, 700, 33);
  assertEqual(odd.carbs + odd.protein + odd.fat + odd.other, 100, "rounded shares with fat still add up to 100:");
});

test("on the Meals tab fat can be entered on a food, shows in the totals and the chart, and goes into the macro split", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    addFoodToDraft(app, "Rice", "carb", "50", "", "");
    addFoodToDraft(app, "Salmon", "protein", "0", "400", "25", "20");
    doc.getElementById("meal-save").click();
    const dayText = doc.getElementById("meal-day-nutrition").innerText;
    if (!dayText.includes("Fat: 20 g")) throw new Error(`the day should say Fat: 20 g: "${dayText}"`);
    expandMeals(doc);
    if (!doc.querySelector("#meal-list .meal").innerText.includes("20 g fat")) throw new Error("the meal should say 20 g fat");
    const split = doc.getElementById("meal-macro-split").innerText;
    for (const expected of ["Carbs 42%", "Protein 21%", "Fat 37%", "Other 0%"]) if (!split.includes(expected)) throw new Error(`the split should say ${expected}: "${split}"`);

    doc.getElementById("chart-nutrient-fat").click();
    if (!doc.getElementById("carb-chart-heading").innerText.includes("Fat")) throw new Error("the chart heading should say fat");
    if (doc.querySelector("#carb-chart line.goal-line")) throw new Error("fat has no goal, so no goal line");
    doc.querySelector("#carb-chart rect.bar-hit").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    if (!doc.getElementById("carb-chart-detail").innerText.includes("20 g of fat")) throw new Error("pressing today's bar should say 20 g of fat");

    // Tapping the saved food in a new meal brings its fat back, and typing the name again fills it in.
    const nameField = doc.getElementById("meal-food-name");
    nameField.value = "Salmon";
    nameField.dispatchEvent(new Event("input", { bubbles: true }));
    assertEqual(doc.getElementById("meal-food-fat").value, "20", "remembered food fills in its fat:");
    doc.getElementById("meal-food-fat").value = "-3";
    doc.getElementById("meal-add-food").click();
    if (!doc.getElementById("meal-error").innerText.trim()) throw new Error("negative fat needs a message");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Macro split ----------

test("the macro split shows where a day's calories come from, adds up to 100, and is empty when no calories were entered", () => {
  assertEqual(Logic.macroSplit(50, 25, 500), { carbs: 40, protein: 20, other: 40 }, "50 g carbs and 25 g protein in 500 kcal:");
  assertEqual(Logic.macroSplit(0, 0, 300), { carbs: 0, protein: 0, other: 100 }, "all other:");
  assertEqual(Logic.macroSplit(100, null, 1000), { carbs: 40, protein: 0, other: 60 }, "no protein entered counts as none:");
  const odd = Logic.macroSplit(33, 33, 700);
  assertEqual(odd.carbs + odd.protein + odd.other, 100, "rounded shares still add up to 100:");
  const over = Logic.macroSplit(100, 50, 200);
  assertEqual([over.carbs + over.protein + over.other, over.other], [100, 0], "calories lower than carbs and protein leave nothing for other:");
  assertEqual([Logic.macroSplit(50, 10, null), Logic.macroSplit(50, 10, 0)], [null, null], "no calories, no split:");
});

test("the Meals tab draws the macro split for a day with calories, and hides it for a day without", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    const box = doc.getElementById("meal-macro-split");
    if (!box.classList.contains("hidden")) throw new Error("with no meals, there is nothing to split");

    addFoodToDraft(app, "Rice", "carb", "50", "", "");
    doc.getElementById("meal-save").click();
    if (!box.classList.contains("hidden")) throw new Error("a day with no calories entered should not show a split");

    addFoodToDraft(app, "Chicken", "protein", "0", "300", "25");
    doc.getElementById("meal-save").click();
    if (box.classList.contains("hidden")) throw new Error("a day with calories should show the split");
    const text = box.innerText;
    for (const expected of ["Carbs 67%", "Protein 33%", "Other 0%"]) if (!text.includes(expected)) throw new Error(`the split should say ${expected}: "${text}"`);
    assertEqual(box.querySelectorAll(".macro-bar span").length, 3, "three pieces in the bar:");
    if (!box.querySelector(".macro-bar").getAttribute("aria-label").includes("67")) throw new Error("the bar needs a spoken description");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Editing a saved meal ----------

test("replacing a meal keeps its id and day, and an unknown id changes nothing", () => {
  const meals = [
    { id: "a", date: "2026-11-02", type: "lunch", foods: [{ name: "Rice", category: "carb", carbs: 45 }] },
    { id: "b", date: "2026-11-02", type: "dinner", foods: [{ name: "Beef", category: "protein", carbs: 0 }] },
  ];
  const changed = Logic.replaceMeal(meals, "a", { type: "snack", foods: [{ name: "Apple", category: "carb", carbs: 25 }] });
  assertEqual(changed.map((meal) => [meal.id, meal.date, meal.type]), [["a", "2026-11-02", "snack"], ["b", "2026-11-02", "dinner"]], "ids, days and types:");
  assertEqual(changed[0].foods[0].name, "Apple", "the foods are replaced:");
  assertEqual(changed[1], meals[1], "other meals are untouched:");
  assertEqual(Logic.replaceMeal(meals, "zzz", { type: "snack", foods: [] }), meals, "unknown id:");
});

test("the meal form stays folded behind Add a meal until opened, and Saving or Cancel folds it again", async () => {
  const app = await openApp();
  const doc = app.doc;
  try {
    showTab(app, "meals");
    const formShown = () => isShown(doc.getElementById("meal-form"));
    const openButton = doc.getElementById("meal-open");
    if (formShown()) throw new Error("the form should be folded away when the tab opens");
    if (!isShown(openButton)) throw new Error("Add a meal should show");
    openButton.click();
    if (!formShown() || isShown(openButton)) throw new Error("Add a meal should open the form and hide itself");

    // Cancel with a food in the meal asks first; saying no keeps the meal being built.
    addFoodToDraft(app, "Rice", "carb", "45");
    let asked = 0;
    app.win.confirm = () => (asked++, false);
    doc.getElementById("meal-cancel").click();
    if (asked !== 1 || !formShown()) throw new Error("Cancel should ask, and keep the form when told no");
    app.win.confirm = () => true;
    doc.getElementById("meal-cancel").click();
    if (formShown() || !isShown(openButton)) throw new Error("Cancel should fold the form away");
    openButton.click();
    assertEqual(doc.querySelectorAll("#meal-draft li").length, 0, "the cancelled food is gone:");

    addFoodToDraft(app, "Rice", "carb", "45");
    doc.getElementById("meal-save").click();
    if (formShown()) throw new Error("saving should fold the form away");
    assertEqual(doc.querySelectorAll("#meal-list .meal").length, 1, "the meal is saved:");

    // Edit opens the form with the meal in it.
    doc.querySelector("#meal-list .meal-toggle").click();
    doc.querySelector("#meal-list button.meal-edit").click();
    if (!formShown()) throw new Error("Edit should open the form");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// Logs lunch (chicken, rice 45, broccoli 6) and returns the helpers the editing tests share.
async function openAppWithLunch() {
  const app = await openApp();
  const doc = app.doc;
  showTab(app, "meals");
  doc.getElementById("meal-type").value = "lunch";
  addFoodToDraft(app, "Chicken", "protein", "");
  addFoodToDraft(app, "Rice", "carb", "45");
  addFoodToDraft(app, "Broccoli", "vegetable", "6");
  doc.getElementById("meal-save").click();
  return {
    app,
    doc,
    card: () => doc.querySelector("#meal-list .meal"),
    draftFoods: () => [...doc.querySelectorAll("#meal-draft li")].map((row) => row.innerText),
    total: () => doc.getElementById("meal-day-total").innerText,
  };
}

test("tapping Edit on a saved meal loads it into the form, and Save changes replaces it", async () => {
  const { app, doc, card, draftFoods, total } = await openAppWithLunch();
  try {
    const originalId = savedData(app).meals[0].id;
    card().querySelector("button.meal-edit").click();
    assertEqual(draftFoods().length, 3, "the meal's foods load into the form:");
    assertEqual(doc.getElementById("meal-type").value, "lunch", "meal type:");
    if (doc.getElementById("meal-save").innerText.trim() !== "Save changes") throw new Error(`the save button reads "${doc.getElementById("meal-save").innerText}"`);
    if (!isShown(doc.getElementById("meal-cancel"))) throw new Error("editing should offer Cancel");
    if (!doc.getElementById("meal-editing").innerText.includes("Lunch")) throw new Error("the form should say which meal is being edited");

    // Remove the broccoli, then save.
    const broccoli = [...doc.querySelectorAll("#meal-draft li")].find((row) => row.innerText.includes("Broccoli"));
    broccoli.querySelector("button.food-remove").click();
    doc.getElementById("meal-save").click();
    assertEqual(doc.querySelectorAll("#meal-list .meal").length, 1, "still one meal:");
    expandMeals(doc);
    if (!card().innerText.includes("45 g carbs") || card().innerText.includes("Broccoli")) throw new Error(`the meal reads "${card().innerText}"`);
    if (!total().includes("45")) throw new Error(`the day's total should drop to 45: "${total()}"`);
    const saved = savedData(app).meals;
    assertEqual([saved.length, saved[0].id, saved[0].foods.length], [1, originalId, 2], "saved meal keeps its id:");
    assertEqual(doc.getElementById("meal-save").innerText.trim(), "Save meal", "the save button goes back to normal:");
    if (isShown(doc.getElementById("meal-cancel"))) throw new Error("Cancel should go away after saving");
    assertEqual(draftFoods().length, 0, "the form is empty again:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("tapping a food in the list lets its category and carbs be changed in place", async () => {
  const { app, doc, card, draftFoods, total } = await openAppWithLunch();
  try {
    card().querySelector("button.meal-edit").click();
    const rice = [...doc.querySelectorAll("#meal-draft li")].find((row) => row.innerText.includes("Rice"));
    rice.querySelector("button.food-edit").click();
    assertEqual(doc.getElementById("meal-food-name").value, "Rice", "name loads:");
    assertEqual(doc.getElementById("meal-food-category").value, "carb", "category loads:");
    assertEqual(doc.getElementById("meal-food-carbs").value, "45", "carbs load:");
    assertEqual(doc.getElementById("meal-add-food").innerText.trim(), "Update food", "the add button becomes Update food:");
    doc.getElementById("meal-food-carbs").value = "30";
    doc.getElementById("meal-add-food").click();
    assertEqual(draftFoods().length, 3, "updating a food does not add a fourth:");
    if (!draftFoods().some((line) => line.includes("Rice") && line.includes("30"))) throw new Error(`Rice should now show 30 g: ${draftFoods()}`);
    assertEqual(doc.getElementById("meal-add-food").innerText.trim(), "Add food", "the button goes back to Add food:");
    doc.getElementById("meal-save").click();
    if (!card().innerText.includes("36 g carbs")) throw new Error(`the meal should total 36 g: "${card().innerText}"`);
    if (!total().includes("36")) throw new Error(`the day's total should be 36: "${total()}"`);

    // The same works on a meal that is still being built, and a food edit can be cancelled.
    doc.getElementById("meal-open").click();
    addFoodToDraft(app, "Cake", "other", "20");
    [...doc.querySelectorAll("#meal-draft li")][0].querySelector("button.food-edit").click();
    if (!isShown(doc.getElementById("meal-food-cancel"))) throw new Error("changing a food should offer Cancel");
    doc.getElementById("meal-food-cancel").click();
    assertEqual([doc.getElementById("meal-food-name").value, doc.getElementById("meal-add-food").innerText.trim()], ["", "Add food"], "cancelling a food change clears the fields:");
    assertEqual(draftFoods().length, 1, "the food is still in the list:");
  } finally {
    closeApp(app);
  }
});

test("cancelling an edit leaves the saved meal exactly as it was", async () => {
  const { app, doc, card, draftFoods } = await openAppWithLunch();
  try {
    const before = JSON.stringify(savedData(app).meals);
    card().querySelector("button.meal-edit").click();
    for (const row of [...doc.querySelectorAll("#meal-draft li")]) row.querySelector("button.food-remove").click();
    doc.getElementById("meal-cancel").click();
    assertEqual(JSON.stringify(savedData(app).meals), before, "saved meals:");
    if (!card().innerText.includes("51 g carbs")) throw new Error(`the meal should still read 51 g: "${card().innerText}"`);
    assertEqual([draftFoods().length, doc.getElementById("meal-save").innerText.trim()], [0, "Save meal"], "the form goes back to normal:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Calories and protein ----------

test("calories and protein are optional on a food, checked, added up, and kept through saving and restoring", () => {
  const food = (name, extra = {}) => ({ name, category: "other", carbs: 10, ...extra });
  assertEqual(Logic.validateFood({ name: "Rice", carbs: 45, calories: null, protein: null }), "", "both blank:");
  assertEqual(Logic.validateFood({ name: "Rice", carbs: 45, calories: 205, protein: 4 }), "", "both filled in:");
  assertEqual(Logic.validateFood({ name: "Rice", carbs: 45, calories: -1, protein: null }), "error.foodCalories", "negative calories:");
  assertEqual(Logic.validateFood({ name: "Rice", carbs: 45, calories: 5001, protein: null }), "error.foodCalories", "too many calories:");
  assertEqual(Logic.validateFood({ name: "Rice", carbs: 45, calories: null, protein: 501 }), "error.foodProtein", "too much protein:");

  const meal = { id: "m", date: "2026-11-03", type: "lunch", foods: [food("Chicken", { calories: 165, protein: 31 }), food("Rice", { calories: 205, protein: 4 }), food("Broccoli", { calories: 35, protein: 3 })] };
  assertEqual([Logic.mealCalories(meal), Logic.mealProtein(meal)], [405, 38], "meal totals:");
  const plain = { id: "p", date: "2026-11-03", type: "snack", foods: [food("Apple")] };
  assertEqual([Logic.mealCalories(plain), Logic.mealProtein(plain)], [null, null], "a meal with no numbers has no totals:");
  assertEqual([Logic.dayCalories([meal, plain], "2026-11-03"), Logic.dayProtein([meal, plain], "2026-11-03")], [405, 38], "day totals ignore meals without numbers:");
  assertEqual(Logic.dayCalories([meal], "2026-11-04"), null, "a day without meals:");

  const kept = Logic.sanitizeMeals([meal, plain, { ...meal, id: "bad", foods: [food("Bad", { calories: "lots" })] }]);
  assertEqual(kept.map((saved) => saved.id), ["m", "p"], "a meal with a bad calorie value is dropped:");
  assertEqual(kept[0].foods[0], { name: "Chicken", category: "other", carbs: 10, calories: 165, protein: 31 }, "the numbers survive:");
  assertEqual(kept[1].foods[0], { name: "Apple", category: "other", carbs: 10 }, "foods without numbers stay as they were:");
  const library = Logic.rememberFood([], food("Rice", { calories: 205, protein: 4 }));
  assertEqual(library[0].calories, 205, "remembered foods keep their calories:");
});

test("a meal's calories and protein show on its foods and card, and the day shows them against the Plan target", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    addFoodToDraft(app, "Rice", "carb", "45");
    doc.getElementById("meal-save").click();
    if (doc.getElementById("meal-day-nutrition").innerText.trim() !== "") throw new Error("with no calories or protein entered, there should be no calories line");

    doc.getElementById("meal-type").value = "lunch";
    addFoodToDraft(app, "Chicken", "protein", "", "165", "31");
    addFoodToDraft(app, "Rice", "carb", "45", "205", "4");
    addFoodToDraft(app, "Broccoli", "vegetable", "6", "35", "3");
    doc.getElementById("meal-save").click();
    expandMeals(doc);
    const lunch = [...doc.querySelectorAll("#meal-list .meal")].find((card) => card.innerText.includes("Lunch"));
    for (const expected of ["405 kcal", "38 g protein", "165 kcal", "31 g protein"]) {
      if (!lunch.innerText.includes(expected)) throw new Error(`the lunch card should show "${expected}": ${lunch.innerText}`);
    }
    const target = app.win.eval("Logic.calorieTarget(state.diet, state.sex, Logic.latestBodyweight(state.bodyweights)).target");
    const line = doc.getElementById("meal-day-nutrition").innerText;
    for (const expected of ["405", target.toLocaleString("en"), "left"]) {
      if (!line.includes(expected)) throw new Error(`with a Plan target, the day's calories should show "${expected}": "${line}"`);
    }
    // Without a Plan target, the day shows just the totals.
    app.win.eval('state.sex = ""; renderMeals();');
    const bare = doc.getElementById("meal-day-nutrition").innerText;
    if (!bare.includes("405") || !bare.includes("38") || bare.includes("left")) throw new Error(`without a target the day should show only totals: "${bare}"`);
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("remembered foods fill in calories and protein, editing a food changes them, and bad numbers are refused", async () => {
  const app = await openApp();
  try {
    const doc = app.doc;
    showTab(app, "meals");
    addFoodToDraft(app, "Rice", "carb", "45", "205", "4");
    doc.getElementById("meal-save").click();
    const name = doc.getElementById("meal-food-name");
    name.value = "rice";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    assertEqual([doc.getElementById("meal-food-calories").value, doc.getElementById("meal-food-protein").value], ["205", "4"], "remembered numbers:");
    name.value = "";
    name.dispatchEvent(new Event("input", { bubbles: true }));

    // Editing: tap the food, change its calories, save.
    doc.querySelector("#meal-list .meal button.meal-edit").click();
    doc.querySelector("#meal-draft li button.food-edit").click();
    assertEqual(doc.getElementById("meal-food-calories").value, "205", "calories load for editing:");
    doc.getElementById("meal-food-calories").value = "300";
    doc.getElementById("meal-add-food").click();
    doc.getElementById("meal-save").click();
    expandMeals(doc);
    if (!doc.querySelector("#meal-list .meal").innerText.includes("300 kcal")) throw new Error("the meal should now show 300 kcal");

    for (const [field, value] of [["meal-food-calories", "-5"], ["meal-food-protein", "9999"]]) {
      doc.getElementById("meal-food-calories").value = "";
      doc.getElementById("meal-food-protein").value = "";
      doc.getElementById("meal-food-name").value = "Egg";
      doc.getElementById(field).value = value;
      doc.getElementById("meal-add-food").click();
      if (doc.querySelectorAll("#meal-draft li").length) throw new Error(`${field} = ${value} should be refused`);
      if (!doc.getElementById("meal-error").innerText.trim()) throw new Error(`${field} = ${value} should show a message`);
    }
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

// ---------- Supersets ----------

test("superset pairs are neighbours that never overlap, and bad saved ones are dropped", () => {
  assertEqual(Logic.sanitizeSupersets([0, 2], 4), [0, 2]);
  assertEqual(Logic.sanitizeSupersets([1, 0, 1, 1], 3), [0], "overlapping pairs keep the first:");
  assertEqual(Logic.sanitizeSupersets([3, -1, 0.5, "a", null], 4), [], "past the end, negative or not a number:");
  assertEqual([Logic.sanitizeSupersets(undefined, 3), Logic.sanitizeSupersets("x", 3)], [[], []]);
  assertEqual([Logic.supersetPartner([0], 0), Logic.supersetPartner([0], 1), Logic.supersetPartner([0], 2)], [1, 0, null]);
});

test("removing an exercise keeps only the pairs that are still neighbours", () => {
  // Exercises A B C D E with pairs A+B and D+E.
  assertEqual(Logic.keepSupersets([0, 3], [true, true, true, true, true]), [0, 3]);
  assertEqual(Logic.keepSupersets([0, 3], [false, true, true, true, true]), [2], "A removed: B alone, D+E moves up:");
  assertEqual(Logic.keepSupersets([0, 3], [true, true, false, true, true]), [0, 2], "C removed: pairs stay put:");
  assertEqual(Logic.keepSupersets([1], [true, true, false, true]), [], "the pair's second exercise removed:");
  assertEqual(Logic.keepSupersets([0], [true, false, false, true]), [], "two removed between would not make neighbours of a broken pair:");
});

test("renaming, merging or deleting an exercise keeps a routine's supersets on the right exercises", () => {
  const data = () => ({
    entries: [],
    routines: [{ id: "r", name: "Push", exercises: ["Cabel Fly", "Bench Press", "Squat", "Row"], supersets: [0, 2] }],
    customExercises: { "Cabel Fly": "Chest" },
  });
  assertEqual(Logic.renameExercise(data(), "Cabel Fly", "Cable Fly", "Chest").routines[0].supersets, [0, 2], "a plain rename changes nothing:");
  assertEqual(Logic.deleteExercise(data(), "Cabel Fly").routines[0].supersets, [1], "Bench Press alone, Squat+Row moves up:");
  assertEqual(Logic.deleteExercise(data(), "Squat").routines[0].supersets, [0], "Squat gone, so Row has no partner:");
  const merged = { ...data(), routines: [{ id: "r", name: "Push", exercises: ["Cabel Fly", "Bench Press", "Cabel Fly", "Row"], supersets: [0, 2] }] };
  assertEqual(Logic.renameExercise(merged, "Cabel Fly", "Bench Press", "Chest").routines[0].supersets, [], "merging two copies of one exercise breaks pairs it made:");
});

function supersetTestData(supersets = [0]) {
  const data = screenTestData();
  const target = { sets: 2, reps: 8 };
  data.routines = [
    { id: "r1", name: "Push", exercises: ["Bench Press", "Overhead Press", "Squat"], targets: { "Bench Press": target, "Overhead Press": target, "Squat": target }, supersets },
  ];
  data.rest = { seconds: 90, autoStart: true, sound: false };
  return data;
}

test("the routine form pairs an exercise with the one below it, disables the neighbours, and saves the pairs", async () => {
  const app = await openApp({ data: supersetTestData([]) });
  try {
    const doc = app.doc;
    showTab(app, "routines");
    doc.querySelector("#routine-list .dash-card").click();
    const edit = [...doc.querySelectorAll("button")].find((b) => isShown(b) && b.innerText.trim() === "Edit");
    if (!edit) throw new Error("the routine should offer Edit");
    edit.click();
    const boxes = () => [...doc.querySelectorAll("#routine-draft input[type=checkbox]")];
    assertEqual(boxes().length, 2, "no box under the last exercise:");
    boxes()[0].click();
    assertEqual(boxes().map((b) => [b.checked, b.disabled]), [[true, false], [false, true]], "the next box is off while a pair uses it:");
    doc.getElementById("routine-form").requestSubmit();
    assertEqual(savedData(app).routines[0].supersets, [0], "saved:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("in focused mode a superset goes to its partner without rest, then rests and comes back", async () => {
  const app = await openApp({ data: supersetTestData() });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    chooseDay(app, "2020-01-09");
    byId("routine-select").value = "r1";
    fireEvent(byId("routine-select"), "change");
    byId("focus-start").click();
    assertEqual(byId("focus-exercise").innerText.trim(), "Bench Press", "starts on the first of the pair:");
    if (!byId("focus-superset").innerText.includes("Overhead Press")) throw new Error(`the screen should name the partner: "${byId("focus-superset").innerText}"`);
    byId("focus-weight").value = "100";
    byId("focus-reps").value = "8";
    byId("focus-done").click();
    assertEqual(byId("focus-exercise").innerText.trim(), "Overhead Press", "after the first set, the partner:");
    if (isShown(byId("focus-rest"))) throw new Error("no rest between the two exercises of a superset");
    byId("focus-weight").value = "60";
    byId("focus-reps").value = "8";
    byId("focus-done").click();
    assertEqual(byId("focus-exercise").innerText.trim(), "Bench Press", "after both, back to the first:");
    if (!isShown(byId("focus-rest"))) throw new Error("the rest should start once both have a set");
    // Second round, then both are finished and the screen stays where it is.
    byId("focus-done").click();
    assertEqual(byId("focus-exercise").innerText.trim(), "Overhead Press", "round two, the partner again:");
    byId("focus-done").click();
    assertEqual(savedData(app).entries.filter((e) => e.date === "2020-01-09").length, 4, "four sets saved:");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("on the Log tab a superset picks the partner, skips the rest after the first set and says so", async () => {
  const app = await openApp({ data: supersetTestData() });
  try {
    const doc = app.doc;
    const byId = (id) => doc.getElementById(id);
    chooseDay(app, "2020-01-09");
    byId("routine-select").value = "r1";
    fireEvent(byId("routine-select"), "change");
    logSetInApp(app, "Bench Press", 100, 8);
    assertEqual(byId("exercise").value, "Overhead Press", "the exercise box moves to the partner:");
    if (isShown(byId("rest-banner"))) throw new Error("no rest after the first exercise of a superset");
    if (!byId("toast").innerText.includes("Superset")) throw new Error(`the message reads "${byId("toast").innerText}"`);
    logSetInApp(app, "Overhead Press", 60, 8);
    assertEqual(byId("exercise").value, "Bench Press", "back to the first exercise:");
    if (!isShown(byId("rest-banner"))) throw new Error("the rest should start after both");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

test("a routine without supersets still rests after every set", async () => {
  const app = await openApp({ data: supersetTestData([]) });
  try {
    const doc = app.doc;
    chooseDay(app, "2020-01-09");
    doc.getElementById("routine-select").value = "r1";
    fireEvent(doc.getElementById("routine-select"), "change");
    logSetInApp(app, "Bench Press", 100, 8);
    if (!isShown(doc.getElementById("rest-banner"))) throw new Error("rest should start after a normal set");
    if (app.errors.length) throw new Error(`the app raised errors: ${app.errors.join("; ")}`);
  } finally {
    closeApp(app);
  }
});

Promise.all(unfinished).then(showResults);
