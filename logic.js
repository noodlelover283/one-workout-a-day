// Pure data logic for One Workout a Day. No DOM access here, so it is easy to test.
const Logic = (() => {
  const MUSCLE_GROUPS = ["Chest", "Back", "Legs", "Shoulders", "Arms", "Core"];

  const DEFAULT_EXERCISES = {
    "Bench Press": "Chest",
    "Incline Dumbbell Press": "Chest",
    "Deadlift": "Back",
    "Barbell Row": "Back",
    "Lat Pulldown": "Back",
    "Pull-Up": "Back",
    "Squat": "Legs",
    "Leg Press": "Legs",
    "Romanian Deadlift": "Legs",
    "Overhead Press": "Shoulders",
    "Lateral Raise": "Shoulders",
    "Bicep Curl": "Arms",
    "Tricep Pushdown": "Arms",
    "Plank (weighted)": "Core",
  };

  const STALL_DAYS = 21;
  const MIN_SESSIONS_TO_JUDGE = 3;
  const DEFAULT_REP_GOAL = 8;

  const THEMES = ["auto", "light", "dark", "contrast"];
  const TEXT_SIZES = [100, 125, 150, 175]; // percent of the normal size
  const DEFAULT_APPEARANCE = { theme: "dark", textSize: 100 };

  // Keeps only valid saved display settings, falling back to the defaults.
  function sanitizeAppearance(saved) {
    const appearance = { ...DEFAULT_APPEARANCE };
    if (saved && THEMES.includes(saved.theme)) appearance.theme = saved.theme;
    if (saved && TEXT_SIZES.includes(saved.textSize)) appearance.textSize = saved.textSize;
    return appearance;
  }

  // "auto" follows the device; the other themes are used as chosen.
  function resolveTheme(theme, deviceIsDark) {
    if (theme === "auto") return deviceIsDark ? "dark" : "light";
    return theme;
  }

  // Typical jump between workouts, per muscle group, in each unit. Lower-body lifts go up in bigger
  // steps than upper-body lifts, and small isolation work goes up least. Kept per unit so the
  // numbers match real plate sizes (5 lb / 2.5 kg) instead of awkward conversions.
  const DEFAULT_WEIGHT_JUMPS = {
    lb: { Legs: 10, Back: 5, Chest: 5, Shoulders: 2.5, Arms: 2.5, Core: 2.5 },
    kg: { Legs: 5, Back: 2.5, Chest: 2.5, Shoulders: 1.25, Arms: 1.25, Core: 1.25 },
  };
  const DAY_MS = 24 * 60 * 60 * 1000;

  const LB_PER_KG = 2.20462262;

  // Weights are always stored in pounds; these convert for display and input.
  function fromLb(pounds, unit) {
    return unit === "kg" ? pounds / LB_PER_KG : pounds;
  }

  function toLb(value, unit) {
    return unit === "kg" ? value * LB_PER_KG : value;
  }

  // A weight in pounds as text in the chosen unit, with at most one decimal, e.g. "61.2".
  function formatWeight(pounds, unit) {
    return String(Math.round(fromLb(pounds, unit) * 10) / 10);
  }

  function toDateString(date) {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
  }

  function daysBetween(earlier, later) {
    const toUtc = (s) => {
      const [y, m, d] = s.split("-").map(Number);
      return Date.UTC(y, m - 1, d);
    };
    return Math.round((toUtc(later) - toUtc(earlier)) / DAY_MS);
  }

  function normalizeName(name) {
    return name.trim().replace(/\s+/g, " ");
  }

  function findKnownExercise(name, customExercises) {
    const lower = normalizeName(name).toLowerCase();
    const all = { ...DEFAULT_EXERCISES, ...customExercises };
    return Object.keys(all).find((known) => known.toLowerCase() === lower) || null;
  }

  // A short note for an exercise, kept with its name: { "Bench Press": "Seat at 3, wide grip" }.
  const EXERCISE_NOTE_MAX_LENGTH = 500;

  // The notes with this one set (or removed, if the text is empty).
  function setExerciseNote(notes, exercise, text) {
    const clean = text.trim().slice(0, EXERCISE_NOTE_MAX_LENGTH);
    const updated = { ...notes };
    if (clean) updated[exercise] = clean;
    else delete updated[exercise];
    return updated;
  }

  // Keeps only valid saved exercise notes: a name, with some text.
  function sanitizeExerciseNotes(saved) {
    const notes = {};
    if (!saved || typeof saved !== "object") return notes;
    for (const [exercise, text] of Object.entries(saved)) {
      if (exercise.length > 0 && exercise.length <= 100 && typeof text === "string" && text.trim()) {
        notes[exercise] = text.trim().slice(0, EXERCISE_NOTE_MAX_LENGTH);
      }
    }
    return notes;
  }

  // The notes after an exercise is renamed. If the new name already had a note, it is kept.
  function renameExerciseNote(notes, from, to) {
    if (!notes || !notes[from]) return notes || {};
    const renamed = { ...notes };
    delete renamed[from];
    if (!renamed[to]) renamed[to] = notes[from];
    return renamed;
  }

  // A routine can give an exercise a target such as 3 sets of 8 reps: routine.targets is
  // { "Bench Press": { sets: 3, reps: 8 } }. A target always has both numbers or does not exist.
  const MAX_TARGET_SETS = 20;
  const MAX_TARGET_REPS = 100;

  const validTarget = (target) =>
    !!target &&
    Number.isInteger(target.sets) && target.sets >= 1 && target.sets <= MAX_TARGET_SETS &&
    Number.isInteger(target.reps) && target.reps >= 1 && target.reps <= MAX_TARGET_REPS;

  // Reads what was typed into the target boxes: { "Bench Press": { sets: "3", reps: "8" } }. Boxes
  // left empty mean no target. Returns { targets } or { error } with a message key.
  function parseTargets(exercises, typed) {
    const targets = {};
    for (const exercise of new Set(exercises)) {
      const sets = ((typed[exercise] && typed[exercise].sets) || "").trim();
      const reps = ((typed[exercise] && typed[exercise].reps) || "").trim();
      if (!sets && !reps) continue;
      const target = { sets: /^\d+$/.test(sets) ? Number(sets) : NaN, reps: /^\d+$/.test(reps) ? Number(reps) : NaN };
      if (!validTarget(target)) return { error: "error.target" };
      targets[exercise] = target;
    }
    return { targets };
  }

  // Keeps only valid saved targets for exercises that are still in the routine.
  function sanitizeTargets(saved, exercises) {
    const targets = {};
    if (!saved || typeof saved !== "object") return targets;
    for (const exercise of new Set(exercises || [])) {
      if (validTarget(saved[exercise])) targets[exercise] = { sets: saved[exercise].sets, reps: saved[exercise].reps };
    }
    return targets;
  }

  // The targets after an exercise is renamed. If the new name already had a target, it is kept.
  function renameTarget(targets, from, to) {
    if (!targets || !targets[from]) return targets || {};
    const renamed = { ...targets };
    delete renamed[from];
    if (!renamed[to]) renamed[to] = targets[from];
    return renamed;
  }

  // How far along an exercise is today: sets logged so far against the routine's target, if any.
  function routineProgress(todaysEntries, exercise, target) {
    const logged = todaysEntries.filter((entry) => entry.exercise === exercise).length;
    return { logged, goal: target ? target.sets : null, done: target ? logged >= target.sets : logged > 0 };
  }

  // A swap replaces one exercise of a routine for a single day without changing the routine:
  // routineSwaps is { "2026-10-24": { routineId: { "0": "Incline Press" } } }, keyed by the exercise's
  // position in the routine so an exercise that appears twice can be swapped on one of its turns.
  const SWAP_DAYS_KEPT = 14;

  // The routine's exercises for one day, with swaps applied. `dayOverrides` is that day's swaps for
  // this routine ({ "0": "Incline Press" }); a swap to an exercise that is not in `known` is ignored.
  // Each slot keeps its `original`, which still decides the slot's target sets and reps.
  function routineSlots(routine, dayOverrides, known) {
    return routine.exercises.map((original, index) => {
      const swap = dayOverrides && dayOverrides[index];
      const exercise = swap && known.includes(swap) ? swap : original;
      return { index, original, exercise, swapped: exercise !== original };
    });
  }

  // A copy of routineSwaps with one swap set, or removed when `exercise` is null. Only the most recent
  // days are kept, so old swaps do not pile up.
  function setRoutineSwap(swaps, date, routineId, index, exercise) {
    const next = {};
    for (const [day, routines] of Object.entries(swaps || {})) next[day] = { ...routines };
    const day = next[date] || (next[date] = {});
    const forRoutine = { ...day[routineId] };
    if (exercise === null) delete forRoutine[index];
    else forRoutine[index] = exercise;
    if (Object.keys(forRoutine).length > 0) day[routineId] = forRoutine;
    else delete day[routineId];
    if (Object.keys(day).length === 0) delete next[date];
    for (const old of Object.keys(next).sort().slice(0, -SWAP_DAYS_KEPT)) delete next[old];
    return next;
  }

  // Keeps only well-formed saved swaps: date -> routine id -> position -> exercise name.
  function sanitizeRoutineSwaps(saved) {
    const clean = {};
    if (!saved || typeof saved !== "object") return clean;
    for (const [date, routines] of Object.entries(saved)) {
      if (!DATE_PATTERN.test(date) || !routines || typeof routines !== "object") continue;
      for (const [routineId, positions] of Object.entries(routines)) {
        if (!positions || typeof positions !== "object") continue;
        for (const [index, exercise] of Object.entries(positions)) {
          if (!/^\d+$/.test(index) || typeof exercise !== "string" || !normalizeName(exercise)) continue;
          ((clean[date] = clean[date] || {})[routineId] = clean[date][routineId] || {})[index] = exercise;
        }
      }
    }
    return clean;
  }

  // ---------- Program: your routines run in order, and one pass through the list is a week ----------

  // The program is { routineIds: [routine ids in order, a routine may repeat], completed: how many workouts
  // are done, lastDate: the day the last one counted, deloadEvery: every how many weeks is a lighter week,
  // 0 for never } or null. A workout counts when its routine is finished, and at most one counts a day.
  const MAX_PROGRAM_WORKOUTS = 100000;
  const PROGRAM_DELOAD_CHOICES = [0, 3, 4, 5, 6];
  const DEFAULT_PROGRAM_DELOAD = 4;

  function sanitizeProgram(saved) {
    if (!saved || typeof saved !== "object" || !Array.isArray(saved.routineIds)) return null;
    const routineIds = saved.routineIds.filter((id) => typeof id === "string" && id !== "");
    if (routineIds.length === 0) return null;
    const completed = Number.isInteger(saved.completed) && saved.completed > 0 ? Math.min(saved.completed, MAX_PROGRAM_WORKOUTS) : 0;
    const lastDate = typeof saved.lastDate === "string" && DATE_PATTERN.test(saved.lastDate) ? saved.lastDate : "";
    // A program saved before deload weeks existed has none.
    const deloadEvery = PROGRAM_DELOAD_CHOICES.includes(saved.deloadEvery) ? saved.deloadEvery : 0;
    return { routineIds, completed, lastDate, deloadEvery };
  }

  function validateProgram(routineIds) {
    return routineIds.length === 0 ? "error.programEmpty" : "";
  }

  // Where the program stands, counting only routines that still exist: the week, the day in it, how many days
  // a week has, the routine due next and whether this is a deload week (every `deloadEvery` weeks).
  // Null when there is no program or none of its routines remain.
  function programStatus(program, knownRoutineIds) {
    if (!program) return null;
    const routineIds = program.routineIds.filter((id) => knownRoutineIds.includes(id));
    if (routineIds.length === 0) return null;
    const { completed, deloadEvery } = program;
    const week = Math.floor(completed / routineIds.length) + 1;
    return {
      routineIds,
      completed,
      week,
      day: (completed % routineIds.length) + 1,
      daysPerWeek: routineIds.length,
      nextRoutineId: routineIds[completed % routineIds.length],
      deloadEvery,
      deload: deloadEvery > 0 && week % deloadEvery === 0,
    };
  }

  // Counts one more finished workout on `date`, unless one already counted that day.
  function completeProgramWorkout(program, date) {
    if (program.lastDate === date) return program;
    return { ...program, completed: Math.min(program.completed + 1, MAX_PROGRAM_WORKOUTS), lastDate: date };
  }

  // ---------- Starter programs: ready-made routines and a program to run them ----------

  // Each starter is a few days; each day becomes a routine, its lifts given as [exercise, sets, reps]. They
  // use only the built-in exercises, so the demos and weight jumps already apply. A common beginner shape:
  // three sets a lift, compound lifts first, no max-effort deadlifts to start with.
  const STARTER_PROGRAMS = {
    ppl: {
      days: [
        { key: "push", lifts: [["Bench Press", 3, 8], ["Overhead Press", 3, 8], ["Incline Dumbbell Press", 3, 10], ["Tricep Pushdown", 3, 12]] },
        { key: "pull", lifts: [["Barbell Row", 3, 8], ["Lat Pulldown", 3, 10], ["Bicep Curl", 3, 12]] },
        { key: "legs", lifts: [["Squat", 3, 8], ["Leg Press", 3, 10], ["Romanian Deadlift", 3, 10]] },
      ],
    },
  };

  // The routines and the program for a starter. `names` gives each day's routine name by its key, in the
  // language shown. Routine ids are fixed, so adding a starter again finds the routines it made before.
  function starterProgram(starterKey, names) {
    const starter = STARTER_PROGRAMS[starterKey];
    const routines = starter.days.map((day) => ({
      id: `starter-${starterKey}-${day.key}`,
      name: names[day.key],
      exercises: day.lifts.map(([exercise]) => exercise),
      targets: Object.fromEntries(day.lifts.map(([exercise, sets, reps]) => [exercise, { sets, reps }])),
    }));
    const program = { routineIds: routines.map((routine) => routine.id), completed: 0, lastDate: "", deloadEvery: DEFAULT_PROGRAM_DELOAD };
    return { routines, program };
  }

  // The sets that suggestions are worked out from: working sets before `date`, leaving out the lighter sets of
  // deload weeks (saved with deload: true), so the week after a deload goes back to where you were.
  function suggestionHistory(entries, date) {
    return entries.filter((entry) => !entry.warmup && !entry.deload && entry.date < date);
  }

  // The program without a deleted routine, or null when that was all it had.
  function removeRoutineFromProgram(program, routineId) {
    if (!program) return null;
    return sanitizeProgram({ ...program, routineIds: program.routineIds.filter((id) => id !== routineId) });
  }

  // Renaming a custom exercise (and optionally changing its muscle group) has to update everything
  // that uses the name. If the new name is another exercise that already exists (a typo fixed into a
  // real name, say), the two are merged: the sets move over and the existing exercise keeps its group.
  // `data` is { entries, routines, customExercises }; a new copy is returned with the final name.
  function renameExercise({ entries, routines, customExercises, exerciseNotes, barbellExercises }, from, to, group, barbell = false) {
    const clean = normalizeName(to);
    const existing = findKnownExercise(clean, customExercises);
    const merging = existing !== null && existing !== from;
    const newName = merging ? existing : clean;
    const custom = { ...customExercises };
    delete custom[from];
    if (!merging) custom[newName] = group;
    return {
      entries: entries.map((entry) => (entry.exercise === from ? { ...entry, exercise: newName } : entry)),
      routines: routines.map((routine) => {
        if (!routine.exercises.includes(from)) return routine;
        const renamed = routine.exercises.map((name) => (name === from ? newName : name));
        const targets = renameTarget(routine.targets, from, newName);
        // After a merge a routine may now list the same exercise twice; keep the first.
        const keep = renamed.map((name, index) => !merging || name !== newName || renamed.indexOf(name) === index);
        const exercises = renamed.filter((name, index) => keep[index]);
        return { ...routine, exercises, targets, ...(routine.supersets ? { supersets: keepSupersets(routine.supersets, keep) } : {}) };
      }),
      customExercises: custom,
      exerciseNotes: renameExerciseNote(exerciseNotes, from, newName),
      barbellExercises: renameBarbellMark(barbellExercises, from, newName, merging, barbell),
      newName,
      merging,
    };
  }

  // Removes a custom exercise, its logged sets, and its place in any routine.
  function deleteExercise({ entries, routines, customExercises, exerciseNotes, barbellExercises }, name) {
    const custom = { ...customExercises };
    delete custom[name];
    const notes = { ...exerciseNotes };
    delete notes[name];
    const marked = { ...barbellExercises };
    delete marked[name];
    return {
      entries: entries.filter((entry) => entry.exercise !== name),
      routines: routines.map((routine) => {
        const targets = { ...routine.targets };
        delete targets[name];
        const keep = routine.exercises.map((exercise) => exercise !== name);
        return {
          ...routine,
          exercises: routine.exercises.filter((exercise, index) => keep[index]),
          targets,
          ...(routine.supersets ? { supersets: keepSupersets(routine.supersets, keep) } : {}),
        };
      }),
      customExercises: custom,
      exerciseNotes: notes,
      barbellExercises: marked,
    };
  }

  // How much would be affected by renaming or deleting an exercise.
  function exerciseUsage({ entries, routines }, name) {
    return {
      sets: entries.filter((entry) => entry.exercise === name).length,
      routines: routines.filter((routine) => routine.exercises.includes(name)).length,
    };
  }

  // The validate functions return the key of an error message (see lang-en.js), or "" if the input is fine.
  function validateEntry({ exercise, weight, reps }) {
    if (!normalizeName(exercise)) return "error.exerciseName";
    if (!(weight >= 0) || Number.isNaN(weight)) return "error.weight";
    if (!Number.isInteger(reps) || reps < 1 || reps > 100) return "error.reps";
    return "";
  }

  // Each entry is one set. Older saves stored "3 sets of 8" as a single entry; split those up.
  function migrateEntries(entries) {
    return entries.flatMap((entry) => {
      if (entry.sets === undefined) return [entry];
      const { sets, ...rest } = entry;
      return Array.from({ length: sets }, (_, index) => ({ ...rest, id: `${entry.id}-${index + 1}` }));
    });
  }

  // Changes one set's exercise, weight and reps. If the exercise name is one we already know (any
  // letter case) the set moves to it; if it is new, a custom exercise is created in `group`. A custom
  // exercise left with no sets and no routine (a typo that has just been corrected) is dropped.
  // `data` is { entries, routines, customExercises }; returns new entries and customExercises.
  function updateSetDetails({ entries, routines, customExercises, exerciseNotes, barbellExercises }, id, { exercise, weight, reps }, group, barbell = false) {
    const old = entries.find((entry) => entry.id === id).exercise;
    const known = findKnownExercise(exercise, customExercises);
    const name = known || normalizeName(exercise);
    const updated = entries.map((entry) => (entry.id === id ? { ...entry, exercise: name, weight, reps } : entry));
    const custom = { ...customExercises };
    const marked = { ...barbellExercises };
    if (!known) {
      custom[name] = group;
      if (barbell) marked[name] = true;
    }
    const stillUsed = updated.some((entry) => entry.exercise === old) || routines.some((routine) => routine.exercises.includes(old));
    const notes = { ...exerciseNotes };
    if (old !== name && custom[old] !== undefined && !stillUsed) {
      delete custom[old];
      delete notes[old];
      delete marked[old];
    }
    return { entries: updated, customExercises: custom, exerciseNotes: notes, barbellExercises: marked, exercise: name, moved: name !== old };
  }

  // Groups sets by exercise, in the order each exercise first appears.
  function groupByExercise(entries) {
    const groups = [];
    for (const entry of entries) {
      let group = groups.find((g) => g.exercise === entry.exercise);
      if (!group) {
        group = { exercise: entry.exercise, sets: [] };
        groups.push(group);
      }
      group.sets.push(entry);
    }
    return groups;
  }

  function validateStallDays(days) {
    if (!Number.isInteger(days) || days < 1 || days > 365) return "error.stallDays";
    return "";
  }

  const MIN_REST_SECONDS = 5;
  const MAX_REST_SECONDS = 3600;

  function validateRestSeconds(seconds) {
    if (!Number.isInteger(seconds) || seconds < MIN_REST_SECONDS || seconds > MAX_REST_SECONDS) {
      return "error.restSeconds";
    }
    return "";
  }

  // 90 -> "1:30", 5 -> "0:05"
  function formatClock(totalSeconds) {
    const seconds = Math.max(0, Math.ceil(totalSeconds));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }

  function validateRepGoal(reps) {
    if (!Number.isInteger(reps) || reps < 1 || reps > 30) return "error.repGoal";
    return "";
  }

  function validateWeightJump(jump) {
    if (!(jump > 0) || jump > 100) return "error.weightJump";
    return "";
  }

  // Suggests the next weight for an exercise from its most recent session (given entries must
  // all be from before today's session). If every set at the heaviest weight reached the rep goal,
  // go up by jumpLb; otherwise repeat the weight and aim for one more rep. Returns null if the
  // exercise has never been done.
  function suggestNext(entries, exercise, repGoal, jumpLb) {
    const last = lastSet(entries, exercise);
    if (!last) return null;
    const session = entries.filter((e) => e.exercise === exercise && e.date === last.date);
    const topWeight = Math.max(...session.map((e) => e.weight));
    const topSets = session.filter((e) => e.weight === topWeight);
    const fewestReps = Math.min(...topSets.map((e) => e.reps));
    const hitGoal = fewestReps >= repGoal;
    // How the sets at the top weight felt only matters once the rep goal was reached: a hard one holds the
    // weight, and sets that were all easy go up two jumps instead of one. Sets with no rating count as neither.
    const held = hitGoal && topSets.some((e) => e.feel === "hard");
    const doubled = hitGoal && !held && topSets.every((e) => e.feel === "easy");
    const weight = !hitGoal || held ? topWeight : topWeight + (doubled ? 2 : 1) * jumpLb;
    return {
      weight,
      reps: hitGoal ? repGoal : Math.min(repGoal, fewestReps + 1),
      increased: hitGoal && !held,
      held,
      doubled,
      sessionDate: last.date,
      session,
    };
  }

  // How a set felt, saved on the set as feel: "easy", "right" or "hard". It is optional.
  const FEELS = ["easy", "right", "hard"];

  // The sets with a feeling that is not one of those lose it, so a bad saved value cannot reach the suggestions.
  function sanitizeEntryFeel(entries) {
    return entries.map((entry) => {
      if (entry.feel === undefined || FEELS.includes(entry.feel)) return entry;
      const clean = { ...entry };
      delete clean.feel;
      return clean;
    });
  }

  // A copy of the sets with one set's feeling set, or cleared when `feel` is null.
  function setFeel(entries, id, feel) {
    return entries.map((entry) => {
      if (entry.id !== id) return entry;
      const next = { ...entry };
      if (feel === null) delete next.feel;
      else next.feel = feel;
      return next;
    });
  }

  // A deload takes this share of the weight off, a common rule of thumb for a lighter week.
  const DELOAD_PERCENT = 10;
  // Once the last session is already this far under the best weight, the deload has been done.
  const DELOAD_DONE_FRACTION = 0.95;

  // A lighter-week suggestion for a stalled exercise: the last session's top weight minus
  // DELOAD_PERCENT, rounded to the nearest jumpLb so it still makes a loadable weight, at the rep
  // goal. Returns null if the exercise has never been done, or if the last session was already a
  // deload (so the suggestion goes back to climbing instead of dropping again and again).
  function deloadNext(entries, exercise, repGoal, jumpLb) {
    const last = lastSet(entries, exercise);
    if (!last) return null;
    const session = entries.filter((e) => e.exercise === exercise && e.date === last.date);
    const topWeight = Math.max(...session.map((e) => e.weight));
    if (topWeight < bestWeight(entries, exercise) * DELOAD_DONE_FRACTION) return null;
    const lighter = (topWeight * (100 - DELOAD_PERCENT)) / 100;
    const weight = jumpLb > 0 ? Math.max(jumpLb, Math.round(lighter / jumpLb) * jumpLb) : lighter;
    return { weight, topWeight, reps: repGoal, sessionDate: last.date, session };
  }

  // The most recently logged set of an exercise (latest date, then latest added), or null.
  function lastSet(entries, exercise) {
    let latest = null;
    for (const entry of entries) {
      if (entry.exercise === exercise && (!latest || entry.date >= latest.date)) latest = entry;
    }
    return latest;
  }

  // ---------- Supersets: two exercises side by side in a routine, done one set each in turn ----------

  // A routine's supersets are the positions of the first exercise of each pair: [0, 2] pairs the 1st with the
  // 2nd and the 3rd with the 4th. A pair is always two neighbours, and pairs never overlap.
  function sanitizeSupersets(saved, length) {
    const firsts = Array.isArray(saved) ? [...new Set(saved.filter(Number.isInteger))].sort((a, b) => a - b) : [];
    const clean = [];
    for (const first of firsts) {
      if (first < 0 || first + 1 >= length) continue;
      if (clean.length > 0 && first === clean[clean.length - 1] + 1) continue;
      clean.push(first);
    }
    return clean;
  }

  // The pairs after some exercises are taken out of the list: `keep` says, for each exercise in the old list,
  // whether it stays. A pair stays only when both its exercises do and they are neighbours again.
  function keepSupersets(supersets, keep) {
    const newIndex = [];
    let next = 0;
    keep.forEach((stays, index) => {
      newIndex[index] = stays ? next++ : null;
    });
    return supersets
      .filter((first) => newIndex[first] !== null && newIndex[first + 1] !== null && newIndex[first + 1] === newIndex[first] + 1)
      .map((first) => newIndex[first]);
  }

  // The position paired with the exercise at `index`, or null when it is not in a superset.
  function supersetPartner(supersets, index) {
    if (supersets.includes(index)) return index + 1;
    if (supersets.includes(index - 1)) return index - 1;
    return null;
  }

  function validateRoutine({ name, exercises }) {
    if (!normalizeName(name)) return "error.routineName";
    if (exercises.length === 0) return "error.routineExercises";
    return "";
  }

  // For each exercise, the dates on which it set a new weight record.
  // The heaviest weight logged so far for an exercise, or null if it has never been logged.
  function bestWeight(entries, exercise) {
    const weights = entries.filter((e) => e.exercise === exercise).map((e) => e.weight);
    return weights.length ? Math.max(...weights) : null;
  }

  // A new set is a record when it beats the best weight already logged. The very first set of an
  // exercise is not called a record, since there is nothing to beat yet.
  function isNewRecord(previousBest, weight) {
    return previousBest !== null && weight > previousBest;
  }

  function recordDates(entries) {
    const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
    const best = {};
    const records = {};
    for (const entry of sorted) {
      if (best[entry.exercise] === undefined || entry.weight > best[entry.exercise]) {
        best[entry.exercise] = entry.weight;
        records[entry.exercise] = entry.date;
      }
    }
    return records;
  }

  // A record younger than this many days gets a "New" tag.
  const NEW_RECORD_DAYS = 7;

  // The heaviest weight logged for each exercise, newest record first. The date is the first day that
  // weight was lifted (the same rule as the plateau check) and the reps are the most done at it that
  // day. Exercises that were only ever logged with no weight (bodyweight) have no record to show.
  function personalRecords(entries) {
    const best = {};
    for (const entry of entries) {
      if (!(entry.weight > 0)) continue;
      const record = best[entry.exercise];
      if (!record || entry.weight > record.weight) {
        best[entry.exercise] = { exercise: entry.exercise, weight: entry.weight, reps: entry.reps, date: entry.date };
      } else if (entry.weight === record.weight) {
        if (entry.date < record.date) {
          record.date = entry.date;
          record.reps = entry.reps;
        } else if (entry.date === record.date) {
          record.reps = Math.max(record.reps, entry.reps);
        }
      }
    }
    return Object.values(best).sort((a, b) => b.date.localeCompare(a.date) || a.exercise.localeCompare(b.exercise));
  }

  // Each muscle group's plateaus: the stretches of `stallDaysOf(group)` days or more between one record in the
  // group and the next (the first session of an exercise counts as a record, as in the plateau check). A
  // finished plateau needs at least MIN_SESSIONS_TO_JUDGE training days inside it, so time off is not counted;
  // one still going is listed when the plateau check calls the group stalled (the same days and sessions).
  // Returns [{ group, plateaus }] in MUSCLE_GROUPS order, each plateau { start, end, days, sessions, brokenBy }
  // newest first, with end and brokenBy null for one still going (days then counts up to today). brokenBy is the
  // heaviest record set on the day that ended it: { exercise, weight, first }, first being that exercise's first
  // session.
  function plateauHistory(entries, muscleOf, today, stallDaysOf = () => STALL_DAYS) {
    const sorted = entries.filter((entry) => entry.date <= today).sort((a, b) => a.date.localeCompare(b.date));
    const best = {};
    const byGroup = {};
    for (const entry of sorted) {
      const group = muscleOf(entry.exercise);
      if (!group) continue;
      const info = byGroup[group] || (byGroup[group] = { records: new Map(), days: new Set() });
      info.days.add(entry.date);
      if (best[entry.exercise] !== undefined && !(entry.weight > best[entry.exercise])) continue;
      const first = best[entry.exercise] === undefined;
      best[entry.exercise] = entry.weight;
      const onDay = info.records.get(entry.date) || [];
      const same = onDay.find((record) => record.exercise === entry.exercise);
      if (same) same.weight = entry.weight;
      else onDay.push({ exercise: entry.exercise, weight: entry.weight, first });
      info.records.set(entry.date, onDay);
    }
    const history = [];
    for (const group of MUSCLE_GROUPS) {
      const info = byGroup[group];
      if (!info) continue;
      const limit = stallDaysOf(group);
      const recordDays = [...info.records.keys()].sort();
      const trainingDays = [...info.days].sort();
      const plateaus = [];
      recordDays.forEach((start, i) => {
        const end = recordDays[i + 1];
        if (end === undefined) {
          const length = daysBetween(start, today);
          if (length >= limit && trainingDays.length >= MIN_SESSIONS_TO_JUDGE) {
            plateaus.push({ start, end: null, days: length, sessions: trainingDays.filter((day) => day > start).length, brokenBy: null });
          }
          return;
        }
        const length = daysBetween(start, end);
        const sessions = trainingDays.filter((day) => day > start && day < end).length;
        if (length >= limit && sessions >= MIN_SESSIONS_TO_JUDGE) {
          const [top] = [...info.records.get(end)].sort((a, b) => b.weight - a.weight || a.exercise.localeCompare(b.exercise));
          plateaus.push({ start, end, days: length, sessions, brokenBy: top });
        }
      });
      if (plateaus.length > 0) history.push({ group, plateaus: plateaus.reverse() });
    }
    return history;
  }

  // One status per muscle group that has been trained at least once.
  function plateauStatus(entries, muscleOf, today, stallDaysOf = () => STALL_DAYS) {
    const records = recordDates(entries);
    const groups = {};
    for (const entry of entries) {
      const group = muscleOf(entry.exercise);
      if (!group) continue;
      const info = groups[group] || (groups[group] = { group, lastTrained: "", lastRecord: "", days: new Set() });
      if (entry.date > info.lastTrained) info.lastTrained = entry.date;
      info.days.add(entry.date);
    }
    for (const exercise of Object.keys(records)) {
      const info = groups[muscleOf(exercise)];
      if (info && records[exercise] > info.lastRecord) info.lastRecord = records[exercise];
    }
    return Object.values(groups)
      .map((info) => {
        const sinceRecord = daysBetween(info.lastRecord, today);
        const sinceTrained = daysBetween(info.lastTrained, today);
        let state = "progressing";
        if (info.days.size < MIN_SESSIONS_TO_JUDGE) state = "new";
        else if (sinceRecord >= stallDaysOf(info.group)) state = "stalled";
        return { group: info.group, state, sinceRecord, sinceTrained, sessions: info.days.size, stallDays: stallDaysOf(info.group) };
      })
      .sort((a, b) => b.sinceRecord - a.sinceRecord);
  }

  // The estimate gets unreliable for long sets, so sets above this many reps are left out.
  const ONE_REP_MAX_MAX_REPS = 12;

  // Epley formula: the weight you could lift once, estimated from a set. A single rep is the weight itself.
  function estimateOneRepMax(weight, reps) {
    return reps === 1 ? weight : weight * (1 + reps / 30);
  }

  // Sets that can give an estimate: some weight on the bar and 1 to 12 reps.
  const canEstimate = (entry) => entry.weight > 0 && entry.reps >= 1 && entry.reps <= ONE_REP_MAX_MAX_REPS;

  // Best estimated one-rep max per date for one exercise, oldest first.
  function oneRepMaxSeries(entries, exercise) {
    const byDate = {};
    for (const entry of entries) {
      if (entry.exercise !== exercise || !canEstimate(entry)) continue;
      byDate[entry.date] = Math.max(byDate[entry.date] || 0, estimateOneRepMax(entry.weight, entry.reps));
    }
    return Object.keys(byDate)
      .sort()
      .map((date) => ({ date, value: byDate[date] }));
  }

  // The set behind the highest estimate ever for an exercise, or null if no set can give one.
  function bestOneRepMax(entries, exercise) {
    let best = null;
    for (const entry of entries) {
      if (entry.exercise !== exercise || !canEstimate(entry)) continue;
      const value = estimateOneRepMax(entry.weight, entry.reps);
      if (!best || value > best.value) best = { value, weight: entry.weight, reps: entry.reps, date: entry.date };
    }
    return best;
  }

  // Heaviest weight per date for one exercise, oldest first.
  function exerciseSeries(entries, exercise) {
    const byDate = {};
    for (const entry of entries) {
      if (entry.exercise !== exercise) continue;
      byDate[entry.date] = Math.max(byDate[entry.date] || 0, entry.weight);
    }
    return Object.keys(byDate)
      .sort()
      .map((date) => ({ date, value: byDate[date] }));
  }

  // Everything the sample data adds has an id starting with "sample-" (bodyweights are marked instead),
  // so it can be told apart from real data and removed again.
  const isSampleId = (id) => typeof id === "string" && id.startsWith("sample-");

  // Eight weeks of push, pull and leg days: [exercise, sets, reps, weight in each week, oldest first].
  // Bench keeps climbing; squat and the leg exercises stalled weeks ago, so the plateau check has something to show.
  const SAMPLE_PROGRAM = {
    Push: {
      daysAgo: 6,
      lifts: [
        ["Bench Press", 3, 8, [115, 120, 125, 125, 130, 135, 135, 140]],
        ["Overhead Press", 3, 8, [65, 65, 70, 70, 75, 75, 80, 80]],
        ["Tricep Pushdown", 3, 10, [40, 40, 45, 45, 45, 50, 50, 55]],
        ["Lateral Raise", 3, 12, [15, 15, 15, 20, 20, 20, 20, 25]],
      ],
    },
    Pull: {
      daysAgo: 4,
      lifts: [
        ["Deadlift", 3, 5, [225, 235, 245, 245, 255, 265, 275, 285]],
        ["Barbell Row", 3, 8, [95, 100, 105, 105, 110, 115, 115, 120]],
        ["Lat Pulldown", 3, 10, [100, 105, 105, 110, 115, 115, 120, 125]],
        ["Bicep Curl", 3, 10, [25, 25, 30, 30, 30, 35, 35, 35]],
      ],
    },
    Leg: {
      daysAgo: 2,
      lifts: [
        ["Squat", 3, 6, [185, 195, 205, 205, 205, 205, 205, 205]],
        ["Leg Press", 3, 10, [270, 270, 270, 270, 270, 270, 270, 270]],
        ["Romanian Deadlift", 3, 8, [155, 155, 155, 155, 155, 155, 155, 155]],
      ],
    },
  };

  // The foods the sample meals are made from, as [name, category, carbs in grams, calories, protein in grams, fat in grams].
  // Chips have only carbs entered, like a food logged in a hurry.
  const SAMPLE_FOODS = {
    oats: ["Oats", "carb", 54, 300, 10, 5],
    eggs: ["Eggs", "protein", 1, 140, 12, 10],
    banana: ["Banana", "carb", 27, 105, 1, 0],
    chicken: ["Chicken", "protein", 0, 165, 31, 4],
    rice: ["Rice", "carb", 45, 205, 4, 0],
    broccoli: ["Broccoli", "vegetable", 6, 35, 3, 0],
    salmon: ["Salmon", "protein", 0, 280, 25, 17],
    sweetPotato: ["Sweet potato", "carb", 40, 170, 4, 0],
    spinach: ["Spinach", "vegetable", 3, 20, 2, 0],
    oliveOil: ["Olive oil", "fat", 0, 120, 0, 14],
    turkeySandwich: ["Turkey sandwich", "carb", 36, 320, 22, 8],
    apple: ["Apple", "carb", 25, 95, 0, 0],
    beef: ["Beef", "protein", 0, 300, 26, 20],
    pasta: ["Pasta", "carb", 60, 300, 11, 1],
    greenBeans: ["Green beans", "vegetable", 7, 35, 2, 0],
    yogurt: ["Greek yogurt", "protein", 6, 100, 17, 0],
    almonds: ["Almonds", "fat", 6, 165, 6, 14],
    shake: ["Protein shake", "protein", 8, 160, 30, 2],
    pbToast: ["Peanut butter toast", "carb", 30, 300, 12, 16],
    bowl: ["Chicken rice bowl", "carb", 85, 720, 52, 12],
    beefPasta: ["Beef pasta", "carb", 105, 900, 48, 30],
    burrito: ["Burrito", "carb", 90, 820, 38, 28],
    pizza: ["Pizza (2 slices)", "carb", 72, 620, 26, 24],
    chips: ["Chips", "other", 15],
  };

  // Two weeks of meals, as [daysAgo, meal type, [food keys], optional note]. Day 4 was not logged, today is partly
  // logged, and the rest run from light days to days near a 3,000 calorie target.
  const SAMPLE_MEALS = [
    [0, "breakfast", ["oats", "eggs", "banana"]],
    [0, "lunch", ["chicken", "rice", "broccoli"]],
    [0, "dinner", ["salmon", "sweetPotato", "spinach", "oliveOil"]],
    [1, "lunch", ["turkeySandwich", "apple"]],
    [1, "dinner", ["beef", "pasta", "greenBeans"]],
    [1, "snack", ["yogurt", "almonds"]],
    [2, "breakfast", ["oats", "eggs", "banana", "pbToast"]],
    [2, "lunch", ["bowl"]],
    [2, "dinner", ["beefPasta"]],
    [2, "snack", ["shake", "almonds"]],
    [3, "breakfast", ["eggs", "pbToast", "banana"]],
    [3, "lunch", ["turkeySandwich", "apple", "yogurt"]],
    [3, "dinner", ["burrito"]],
    [3, "snack", ["shake", "almonds"]],
    [5, "breakfast", ["oats", "shake", "banana"]],
    [5, "lunch", ["bowl"]],
    [5, "dinner", ["salmon", "rice", "broccoli", "oliveOil"]],
    [5, "snack", ["pbToast", "yogurt"]],
    [6, "breakfast", ["eggs", "pbToast"]],
    [6, "lunch", ["burrito"]],
    [6, "dinner", ["pizza"], "Ate out, guessed the portions"],
    [6, "snack", ["chips"]],
    [7, "breakfast", ["oats", "eggs", "banana"]],
    [7, "lunch", ["bowl"]],
    [7, "dinner", ["beefPasta"]],
    [7, "snack", ["shake", "almonds", "yogurt", "pbToast"]],
    [8, "breakfast", ["oats", "eggs", "banana", "shake"]],
    [8, "lunch", ["turkeySandwich", "apple"]],
    [8, "dinner", ["salmon", "sweetPotato", "spinach", "oliveOil"]],
    [8, "snack", ["pbToast", "almonds"]],
    [9, "breakfast", ["oats", "eggs", "pbToast"]],
    [9, "lunch", ["bowl"]],
    [9, "dinner", ["burrito"]],
    [9, "snack", ["shake", "almonds"]],
    [10, "breakfast", ["eggs", "banana", "pbToast"]],
    [10, "lunch", ["bowl"]],
    [10, "dinner", ["beefPasta"]],
    [10, "snack", ["yogurt", "almonds", "shake", "apple"]],
    [11, "breakfast", ["oats", "banana"], "Light day, skipped the gym"],
    [11, "lunch", ["turkeySandwich", "yogurt"]],
    [11, "dinner", ["salmon", "rice", "spinach"]],
    [11, "snack", ["pbToast"]],
    [12, "breakfast", ["oats", "eggs", "banana", "pbToast"]],
    [12, "lunch", ["bowl"], "Meal prepped on Sunday"],
    [12, "dinner", ["beefPasta"]],
    [12, "snack", ["shake", "almonds"]],
    [13, "breakfast", ["oats", "eggs", "banana"]],
    [13, "lunch", ["burrito"]],
    [13, "dinner", ["chicken", "sweetPotato", "broccoli", "oliveOil"]],
    [13, "snack", ["shake", "pbToast", "yogurt"]],
  ];

  // Glasses of water on the days it was counted, as [daysAgo, glasses]. The sample's daily water goal is 8.
  const SAMPLE_WATER = [[0, 3], [1, 8], [2, 7], [3, 8], [4, 6], [6, 9], [7, 7], [8, 8], [9, 5], [10, 8]];

  // Two meals saved as favorites, as [name, meal type, [food keys]].
  const SAMPLE_FAVORITES = [
    ["Usual breakfast", "breakfast", ["oats", "eggs", "banana"]],
    ["Chicken rice bowl", "lunch", ["bowl"]],
  ];

  // What the sample fills in when nothing of the kind is set yet: a Plan (a 30-year-old man, 178 cm, active, bulking),
  // a daily carbs goal and a daily water goal.
  const SAMPLE_PLAN = { sex: "male", diet: { age: 30, heightCm: 178, activity: "active", goal: "bulk", pace: 1, adjust: 0 } };
  const SAMPLE_CARB_GOAL = 300;
  const SAMPLE_WATER_GOAL = 8;

  function sampleData(today) {
    const now = new Date(today + "T00:00:00");
    const dayString = (daysAgo) => {
      const d = new Date(now);
      d.setDate(d.getDate() - daysAgo);
      return toDateString(d);
    };
    const entries = [];
    const weeks = SAMPLE_PROGRAM.Push.lifts[0][3].length;
    for (let week = 0; week < weeks; week++) {
      for (const { daysAgo, lifts } of Object.values(SAMPLE_PROGRAM)) {
        for (const [exercise, sets, reps, weights] of lifts) {
          for (let i = 0; i < sets; i++) {
            entries.push({ id: `sample-${entries.length}`, date: dayString((weeks - 1 - week) * 7 + daysAgo), exercise, weight: weights[week], reps });
          }
        }
      }
    }
    const bodyweights = [[56, 172.0], [49, 172.6], [42, 173.5], [35, 173.8], [28, 174.2], [21, 175.0], [14, 175.8], [7, 176.1], [1, 176.5]].map(([ago, w]) => ({
      date: dayString(ago),
      weight: w,
      sample: true,
    }));
    const routines = Object.entries(SAMPLE_PROGRAM).map(([name, { lifts }]) => ({
      id: `sample-routine-${name.toLowerCase()}`,
      name: `${name} Day`,
      exercises: lifts.map(([exercise]) => exercise),
      targets: Object.fromEntries(lifts.slice(0, 2).map(([exercise, sets, reps]) => [exercise, { sets, reps }])),
    }));
    const toFood = ([name, category, carbs, calories, protein, fat]) => foodFields({ name, category, carbs, calories, protein, fat });
    const meals = SAMPLE_MEALS.map(([daysAgo, type, foodKeys, note], index) => ({
      id: `sample-meal-${index}`,
      date: dayString(daysAgo),
      type,
      foods: foodKeys.map((key) => toFood(SAMPLE_FOODS[key])),
      ...(note ? { note } : {}),
    }));
    const favoriteMeals = SAMPLE_FAVORITES.map(([name, type, foodKeys], index) => ({
      id: `sample-favorite-${index}`,
      name,
      type,
      foods: foodKeys.map((key) => toFood(SAMPLE_FOODS[key])),
    }));
    const water = Object.fromEntries(SAMPLE_WATER.map(([daysAgo, glasses]) => [dayString(daysAgo), glasses]));
    return { entries, bodyweights, routines, meals, favoriteMeals, water };
  }

  // The settings the sample can fill in, by name. Each is filled only when nothing of the kind is set yet, and
  // the names it filled are kept (in sampleSettings) so removing the sample undoes only those.
  const planUntouched = (data) => !data.diet || (data.diet.age === null && data.diet.heightCm === null && !data.sex);

  // The state's data with the sample added: lists, favorites, water days and, where nothing is set yet, a Plan and
  // goals. Anything already added is skipped, so loading twice changes nothing. Water days the user already counted
  // are left as they are.
  function withSampleData(data, sample) {
    const missing = (have, extra) => extra.filter((item) => !have.some((existing) => existing.id === item.id));
    const favorites = data.favoriteMeals || [];
    const water = data.water || {};
    const newWaterDays = Object.keys(sample.water || {}).filter((date) => !(date in water));
    const settings = [...(data.sampleSettings || [])];
    const filled = {};
    const fill = (name, value) => {
      if (!settings.includes(name)) settings.push(name);
      Object.assign(filled, value);
    };
    if (planUntouched(data)) fill("plan", { sex: SAMPLE_PLAN.sex, diet: { ...SAMPLE_PLAN.diet } });
    if (data.carbGoal === null || data.carbGoal === undefined) fill("carbGoal", { carbGoal: SAMPLE_CARB_GOAL });
    if (data.waterGoal === null || data.waterGoal === undefined) fill("waterGoal", { waterGoal: SAMPLE_WATER_GOAL });
    return {
      entries: [...data.entries, ...missing(data.entries, sample.entries)],
      routines: [...data.routines, ...missing(data.routines, sample.routines)],
      meals: [...data.meals, ...missing(data.meals, sample.meals)],
      favoriteMeals: [
        ...favorites,
        ...missing(favorites, sample.favoriteMeals || []).filter((fav) => !favorites.some((known) => known.name.toLowerCase() === fav.name.toLowerCase())),
      ],
      water: { ...water, ...Object.fromEntries(newWaterDays.map((date) => [date, sample.water[date]])) },
      sampleWater: [...new Set([...(data.sampleWater || []), ...newWaterDays])],
      sampleSettings: settings,
      ...filled,
      bodyweights: [
        ...data.bodyweights,
        ...sample.bodyweights.filter((weight) => !data.bodyweights.some((existing) => existing.sample && existing.date === weight.date)),
      ],
    };
  }

  // The state's data without any sample data. The user's own entries, routines, meals, favorites, water and weights
  // stay, and so do settings the sample did not fill in.
  function withoutSampleData(data) {
    const real = (item) => !isSampleId(item.id);
    const filled = data.sampleSettings || [];
    const water = { ...(data.water || {}) };
    for (const date of data.sampleWater || []) delete water[date];
    return {
      entries: data.entries.filter(real),
      routines: data.routines.filter(real),
      meals: data.meals.filter(real),
      favoriteMeals: (data.favoriteMeals || []).filter(real),
      water,
      sampleWater: [],
      sampleSettings: [],
      ...(filled.includes("plan") ? { sex: "", diet: { ...DEFAULT_DIET } } : {}),
      ...(filled.includes("carbGoal") ? { carbGoal: null } : {}),
      ...(filled.includes("waterGoal") ? { waterGoal: null } : {}),
      bodyweights: data.bodyweights.filter((weight) => !weight.sample),
    };
  }

  const hasSampleData = (data) =>
    [...data.entries, ...data.routines, ...data.meals, ...(data.favoriteMeals || [])].some((item) => isSampleId(item.id)) ||
    data.bodyweights.some((weight) => weight.sample) ||
    (data.sampleWater || []).length > 0;

  // Keeps only valid saved sample bookkeeping: the dates of water days the sample added, and the names of the
  // settings it filled in.
  const sanitizeSampleWater = (saved) => (Array.isArray(saved) ? saved.filter((date) => typeof date === "string" && DATE_PATTERN.test(date)) : []);
  const sanitizeSampleSettings = (saved) => (Array.isArray(saved) ? saved.filter((name) => ["plan", "carbGoal", "waterGoal"].includes(name)) : []);

  // One well-reviewed tutorial video (a YouTube video id) for each built-in exercise.
  const DEMO_VIDEOS = {
    "Bench Press": "4Y2ZdHCOXok",
    "Incline Dumbbell Press": "IP4oeKh1Sd4",
    "Deadlift": "XxWcirHIwVo",
    "Barbell Row": "FWJR5Ve8bnQ",
    "Lat Pulldown": "SALxEARiMkw",
    "Pull-Up": "XB_7En-zf_M",
    "Squat": "gcNh17Ckjgg",
    "Leg Press": "K5n2vg3oZa4",
    "Romanian Deadlift": "3VXmecChYYM",
    "Overhead Press": "KP1sYz2VICk",
    "Lateral Raise": "PzsMitRdI_8",
    "Bicep Curl": "ykJmrZ5v0Oo",
    "Tricep Pushdown": "-zLyUAo1gMw",
    "Plank (weighted)": "LDK-UG8XZfM",
  };

  // Built-in exercises open their tutorial video; any other exercise opens a YouTube search for it.
  function demoUrl(exercise) {
    if (Object.prototype.hasOwnProperty.call(DEMO_VIDEOS, exercise)) {
      return `https://www.youtube.com/watch?v=${DEMO_VIDEOS[exercise]}`;
    }
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${normalizeName(exercise)} proper form`)}`;
  }

  // The date strings for every day of a month (month 0 = January), laid out in weeks that start on
  // weekStart (0 = Sunday ... 6 = Saturday). Days that belong to the neighbouring months are null.
  function monthCells(year, month, weekStart) {
    const leading = (new Date(year, month, 1).getDay() - weekStart + 7) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells = Array(leading).fill(null);
    for (let day = 1; day <= daysInMonth; day++) cells.push(toDateString(new Date(year, month, day)));
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }

  // The date a calendar week starts on (weekStart: 0 = Sunday ... 6 = Saturday) for any date in it.
  function weekStartOf(dateString, weekStart) {
    const [year, month, day] = dateString.split("-").map(Number);
    const daysIntoWeek = (new Date(year, month - 1, day).getDay() - weekStart + 7) % 7;
    return toDateString(new Date(year, month - 1, day - daysIntoWeek));
  }

  // Weeks in a row with at least `goal` workout days (one, when there is no goal), counting back from this
  // week. A week that has not reached the goal yet does not break the streak, so it only ends once a whole
  // week has passed without reaching it. Days after today are not counted.
  function currentWeeklyStreak(workoutDates, today, weekStart, goal = 1) {
    const daysIn = new Map();
    for (const date of new Set(workoutDates)) {
      if (date > today) continue;
      const week = weekStartOf(date, weekStart);
      daysIn.set(week, (daysIn.get(week) || 0) + 1);
    }
    const reached = (week) => (daysIn.get(week) || 0) >= goal;
    const weekBefore = (weekStartDate) => {
      const [year, month, day] = weekStartDate.split("-").map(Number);
      return toDateString(new Date(year, month - 1, day - 7));
    };
    let week = weekStartOf(today, weekStart);
    if (!reached(week)) week = weekBefore(week);
    let streak = 0;
    while (reached(week)) {
      streak += 1;
      week = weekBefore(week);
    }
    return streak;
  }

  // An ordered (Bayer 8x8) dither of soft waves: 1 where a dot is drawn, 0 where it is not. The waves
  // repeat exactly across the width and height, so the pattern tiles with no seam and can drift forever.
  const BAYER_8 = [
    0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
    3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
  ];
  function ditherDots(width, height) {
    const dots = new Uint8Array(width * height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const across = Math.sin((2 * Math.PI * x) / width);
        const diagonal = Math.sin(2 * Math.PI * (y / height + (2 * x) / width));
        const brightness = 0.4 + 0.18 * across + 0.18 * diagonal;
        const threshold = (BAYER_8[(y % 8) * 8 + (x % 8)] + 0.5) / 64;
        dots[y * width + x] = brightness > threshold ? 1 : 0;
      }
    }
    return dots;
  }

  // The numbers for the stat strip: workout days and working sets this week and last week, and the
  // weekly streak (weeks that reached `goal` workout days, or had any workout when there is no goal).
  // Warm-up sets are left out, the same as everywhere else.
  function weekAtAGlance(entries, today, weekStart, goal = null) {
    const working = workingSets(entries);
    const thisWeek = weekStartOf(today, weekStart);
    const [year, month, day] = thisWeek.split("-").map(Number);
    const lastWeek = toDateString(new Date(year, month - 1, day - 7));
    const counts = { [thisWeek]: { days: new Set(), sets: 0 }, [lastWeek]: { days: new Set(), sets: 0 } };
    for (const entry of working) {
      if (entry.date > today) continue;
      const bucket = counts[weekStartOf(entry.date, weekStart)];
      if (!bucket) continue;
      bucket.days.add(entry.date);
      bucket.sets += 1;
    }
    return {
      workouts: counts[thisWeek].days.size,
      workoutsLastWeek: counts[lastWeek].days.size,
      sets: counts[thisWeek].sets,
      setsLastWeek: counts[lastWeek].sets,
      streak: currentWeeklyStreak(new Set(working.map((entry) => entry.date)), today, weekStart, goal || 1),
    };
  }

  // How many weeks the weekly volume chart covers, and the range of hard sets per muscle group per
  // week that training guidance commonly gives for building muscle (a reference, not a rule).
  const VOLUME_WEEKS = 8;
  const VOLUME_RANGE = { low: 10, high: 20 };

  // Sets logged per week for each muscle group that has ever been trained, over the last `weekCount`
  // weeks ending with the week of `today`. counts[i] belongs to weeks[i] (oldest first); weeks hold
  // each week's first date. Every logged set counts, since sets are not marked as warm-ups.
  function weeklyVolume(entries, muscleOf, today, weekStart, weekCount = VOLUME_WEEKS) {
    const [year, month, day] = weekStartOf(today, weekStart).split("-").map(Number);
    const weeks = Array.from({ length: weekCount }, (_, i) =>
      toDateString(new Date(year, month - 1, day - 7 * (weekCount - 1 - i)))
    );
    const indexOfWeek = new Map(weeks.map((week, i) => [week, i]));
    const byGroup = {};
    for (const entry of entries) {
      const group = muscleOf(entry.exercise);
      if (!group) continue;
      const row = byGroup[group] || (byGroup[group] = { group, counts: new Array(weekCount).fill(0) });
      const index = indexOfWeek.get(weekStartOf(entry.date, weekStart));
      if (index !== undefined) row.counts[index] += 1;
    }
    return { weeks, groups: MUSCLE_GROUPS.filter((group) => byGroup[group]).map((group) => byGroup[group]) };
  }

  // The muscle groups that fell under the low end of the band last week: from `weeklyVolume`'s groups, those
  // trained before this week (within the weeks shown) whose last finished week had fewer sets than
  // VOLUME_RANGE.low. This week is left out, since it is not over. A group first trained this week, or not
  // trained within the weeks shown, is never marked. Returns [{ group, sets }] in the same order.
  function lowVolumeGroups(groups) {
    return groups
      .filter(({ counts }) => counts.length >= 2 && counts.slice(0, -1).some((count) => count > 0) && counts[counts.length - 2] < VOLUME_RANGE.low)
      .map(({ group, counts }) => ({ group, sets: counts[counts.length - 2] }));
  }

  // ---------- Monthly recap ----------

  // The month's numbers for the recap (`month` counts from 0, like a Date): workout days (and last month's),
  // working sets, weight lifted in pounds, the exercises that set a new top weight, the most-trained muscle
  // group, the exercise that gained the most (as a percent), how many weeks starting in the month reached the
  // goal, and the first and last bodyweight. Days after `today` count for nothing, and so do warm-ups. A new
  // top weight needs an earlier session of the exercise to beat, as everywhere else in the app.
  function monthlyRecap(entries, year, month, { muscleOf, weekStart, goal, bodyweights, today }) {
    const working = workingSets(entries).filter((entry) => entry.date <= today);
    const first = toDateString(new Date(year, month, 1));
    const next = toDateString(new Date(year, month + 1, 1));
    const previous = toDateString(new Date(year, month - 1, 1));
    const inMonth = working.filter((entry) => entry.date >= first && entry.date < next);
    const daysOf = (list) => new Set(list.map((entry) => entry.date));

    const setsByGroup = {};
    for (const entry of inMonth) {
      const group = muscleOf(entry.exercise);
      if (group) setsByGroup[group] = (setsByGroup[group] || 0) + 1;
    }
    const topGroup = MUSCLE_GROUPS.reduce((best, group) => (setsByGroup[group] > (best ? best.sets : 0) ? { group, sets: setsByGroup[group] } : best), null);

    const topBefore = new Map();
    for (const entry of working) {
      if (entry.date < first && entry.weight > 0 && !(topBefore.get(entry.exercise) >= entry.weight)) topBefore.set(entry.exercise, entry.weight);
    }
    const topInMonth = new Map();
    for (const entry of inMonth) {
      if (entry.weight > 0 && !(topInMonth.get(entry.exercise) >= entry.weight)) topInMonth.set(entry.exercise, entry.weight);
    }
    const records = [...topInMonth]
      .filter(([exercise, weight]) => topBefore.has(exercise) && weight > topBefore.get(exercise))
      .map(([exercise, weight]) => ({ exercise, weight, previous: topBefore.get(exercise), percent: ((weight - topBefore.get(exercise)) / topBefore.get(exercise)) * 100 }))
      .sort((a, b) => b.percent - a.percent || a.exercise.localeCompare(b.exercise));

    // Calendar weeks that start inside the month (and have started), and how many of them reached the goal.
    let goalWeeks = null;
    if (goal) {
      const workoutDays = daysOf(working);
      let done = 0;
      let total = 0;
      for (let date = first; date < next && date <= today; date = toDateString(new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8)) + 1))) {
        if (weekStartOf(date, weekStart) !== date) continue;
        const [y, m, d] = date.split("-").map(Number);
        const days = Array.from({ length: 7 }, (_, i) => toDateString(new Date(y, m - 1, d + i))).filter((day) => workoutDays.has(day)).length;
        total += 1;
        if (days >= goal) done += 1;
      }
      if (total > 0) goalWeeks = { done, total };
    }

    const weights = bodyweights.filter((entry) => entry.date >= first && entry.date < next && entry.date <= today).sort((a, b) => a.date.localeCompare(b.date));
    return {
      workouts: daysOf(inMonth).size,
      workoutsPrevious: daysOf(working.filter((entry) => entry.date >= previous && entry.date < first)).size,
      sets: inMonth.length,
      volumeLb: inMonth.reduce((sum, entry) => sum + entry.weight * entry.reps, 0),
      records,
      improved: records.length > 0 ? records[0] : null,
      topGroup,
      goalWeeks,
      bodyweight: weights.length > 0 ? { from: weights[0].weight, to: weights[weights.length - 1].weight, count: weights.length } : null,
    };
  }

  // Can the app open with no connection? It needs a browser that allows offline use, an active service
  // worker, and the app's files saved by it. Returns the end of a message key: "unavailable", "ready"
  // or "notReady" (everything is fine, but the files have not been saved yet).
  function offlineStatus({ supported, hasWorker, hasFiles }) {
    if (!supported) return "unavailable";
    return hasWorker && hasFiles ? "ready" : "notReady";
  }

  // Only exercises done with a barbell get the plate calculator. These built-in ones do; an exercise
  // someone adds is marked with a checkbox, kept as { "Landmine Press": true }.
  const BARBELL_EXERCISES = ["Bench Press", "Deadlift", "Barbell Row", "Squat", "Romanian Deadlift", "Overhead Press"];

  const usesBarbell = (exercise, barbellExercises) => BARBELL_EXERCISES.includes(exercise) || Boolean(barbellExercises && barbellExercises[exercise]);

  // Keeps only valid saved barbell marks: a name, marked true.
  function sanitizeBarbellExercises(saved) {
    const marked = {};
    if (!saved || typeof saved !== "object") return marked;
    for (const [exercise, value] of Object.entries(saved)) {
      if (exercise.length > 0 && exercise.length <= 100 && value === true) marked[exercise] = true;
    }
    return marked;
  }

  // The marks after an exercise is renamed. Renaming keeps the mark as the checkbox says; merging into
  // another exercise leaves that exercise as it was.
  function renameBarbellMark(marked, from, to, merging, barbell) {
    const updated = { ...marked };
    delete updated[from];
    if (!merging) {
      if (barbell) updated[to] = true;
      else delete updated[to];
    }
    return updated;
  }

  // The plate calculator: which plates to load on each side of a bar for a target weight. The plates
  // are the common ones; the bar choices are the common bars. All weights are in the chosen unit.
  const PLATES = { lb: [45, 25, 10, 5, 2.5], kg: [25, 20, 15, 10, 5, 2.5, 1.25] };
  const BARS = { lb: [45, 35, 15], kg: [20, 15, 10] };
  const DEFAULT_BARS = { lb: 45, kg: 20 };

  // The plates for one side, biggest first, and the weight they actually make. If the target cannot be
  // made exactly, `short` is how far under it the closest load is. Returns null if there is no target.
  function platesPerSide(target, bar, plates) {
    if (!(target > 0)) return null;
    if (target < bar) return { tooLight: true, perSide: [], loaded: bar, short: 0 };
    const round = (value) => Math.round(value * 1000) / 1000;
    let remaining = round((target - bar) / 2);
    const perSide = [];
    for (const plate of plates) {
      while (remaining >= plate) {
        perSide.push(plate);
        remaining = round(remaining - plate);
      }
    }
    const loaded = round(bar + 2 * perSide.reduce((sum, plate) => sum + plate, 0));
    return { tooLight: false, perSide, loaded, short: round(target - loaded) };
  }

  // Warm-up sets are saved with warmup: true. Records, volume, plateaus and suggestions only look at
  // the working sets, so a warm-up never counts as progress.
  const workingSets = (entries) => entries.filter((entry) => !entry.warmup);

  // The ramp: the bar for 10 reps, then these shares of the working weight for fewer reps.
  const WARMUP_STEPS = [
    { share: 0, reps: 10 },
    { share: 0.5, reps: 5 },
    { share: 0.7, reps: 3 },
    { share: 0.85, reps: 1 },
  ];
  // A working weight this close to the bar (in bars) needs no warm-up.
  const WARMUP_MIN_BARS = 1.5;

  // Warm-up sets, lightest first, for a working weight in the chosen unit. Each weight is rounded down
  // to what the plates can make; steps that land on the previous weight or on the working weight are
  // dropped. Empty when the working weight is so light that no warm-up is needed.
  function warmupSets(workingWeight, bar, plates) {
    if (!(workingWeight > bar * WARMUP_MIN_BARS)) return [];
    const sets = [];
    for (const step of WARMUP_STEPS) {
      const { loaded } = platesPerSide(step.share === 0 ? bar : workingWeight * step.share, bar, plates);
      const previous = sets[sets.length - 1];
      if (loaded >= workingWeight || (previous && loaded <= previous.weight)) continue;
      sets.push({ weight: loaded, reps: step.reps });
    }
    return sets;
  }

  // Keeps only valid saved bar choices, falling back to the usual bar for each unit.
  function sanitizeBarWeights(saved) {
    const bars = { ...DEFAULT_BARS };
    for (const unit of Object.keys(BARS)) {
      if (saved && BARS[unit].includes(saved[unit])) bars[unit] = saved[unit];
    }
    return bars;
  }

  // Strength levels compare the best estimated one-rep max with gym lifters of the same sex and
  // bodyweight, using the tables in strength-data.js (FitnessVolt Strength Standards, CC BY 4.0, from
  // lifts reported to Symmetric Strength). The five levels sit at the weights that 10, 25, 50, 75 and
  // 90 percent of those lifters reach: Beginner is stronger than the weakest tenth, Novice the weakest
  // quarter, Intermediate the typical lifter (the median), Advanced the top quarter, Elite the top tenth.
  const STRENGTH_LEVELS = ["Beginner", "Novice", "Intermediate", "Advanced", "Elite"];
  const STRENGTH_LIFTS = Object.keys(STRENGTH_DATA.lifts);
  const STRENGTH_SEXES = Object.keys(STRENGTH_DATA.bodyweightKg);

  // The five level weights (pounds) for a lift at a bodyweight (pounds). The tables are for bodyweight
  // classes, so between the middles of two neighbouring classes the weights are blended, which avoids a
  // jump at a class edge; below the lightest and above the heaviest class the end class is used.
  // Returns null when there is no table for this sex and lift, or no bodyweight.
  function strengthThresholds(sex, exercise, bodyweightLb) {
    const rows = STRENGTH_DATA.lifts[exercise] && STRENGTH_DATA.lifts[exercise][sex];
    if (!rows || !(bodyweightLb > 0)) return null;
    const centres = STRENGTH_DATA.bodyweightKg[sex];
    const kg = bodyweightLb / LB_PER_KG;
    if (kg <= centres[0]) return [...rows[0]];
    if (kg >= centres[centres.length - 1]) return [...rows[rows.length - 1]];
    const upper = centres.findIndex((centre) => centre >= kg);
    const share = (kg - centres[upper - 1]) / (centres[upper] - centres[upper - 1]);
    return rows[upper].map((value, level) => rows[upper - 1][level] + (value - rows[upper - 1][level]) * share);
  }

  // How a lift compares: the ratio to bodyweight, the highest level reached (an index into
  // STRENGTH_LEVELS, or -1 if below Beginner) and the next level with the weight needed to reach it.
  // Returns null when there is no table for this sex and lift, or no bodyweight.
  function strengthLevel(sex, exercise, oneRepMax, bodyweight) {
    const thresholds = strengthThresholds(sex, exercise, bodyweight);
    if (!thresholds) return null;
    const reached = thresholds.filter((minimum) => oneRepMax >= minimum).length - 1;
    const next = reached + 1 < thresholds.length ? { level: STRENGTH_LEVELS[reached + 1], weight: thresholds[reached + 1] } : null;
    return { ratio: oneRepMax / bodyweight, reached, level: reached >= 0 ? STRENGTH_LEVELS[reached] : null, next };
  }

  // The most recent bodyweight in pounds, or null if none was logged.
  function latestBodyweight(bodyweights) {
    if (bodyweights.length === 0) return null;
    return [...bodyweights].sort((a, b) => b.date.localeCompare(a.date))[0].weight;
  }

  // Body measurements are stored in centimetres: [{ date, name, cm }], one per day and name.
  const MEASUREMENTS = [
    "Neck", "Shoulders", "Chest", "Waist", "Hips",
    "LeftArm", "RightArm", "LeftForearm", "RightForearm", "LeftThigh", "RightThigh", "LeftCalf", "RightCalf",
    "Arm", "Thigh",
  ];
  // "Arm" and "Thigh" are the first versions of these, from before they had a left and a right side. They
  // stay so that old readings keep their history, but are only offered while they have readings.
  const UNSIDED_MEASUREMENTS = ["Arm", "Thigh"];
  const CM_PER_INCH = 2.54;
  const MAX_MEASUREMENT_CM = 300;

  // Lengths follow the weight toggle: pounds go with inches, kilograms with centimetres.
  const lengthUnitFor = (weightUnit) => (weightUnit === "kg" ? "cm" : "in");
  const lengthToCm = (value, weightUnit) => (weightUnit === "kg" ? value : value * CM_PER_INCH);
  const cmToLength = (cm, weightUnit) => (weightUnit === "kg" ? cm : cm / CM_PER_INCH);

  // A length in the chosen unit as text with at most one decimal, e.g. "81.3".
  function formatLength(cm, weightUnit) {
    return String(Math.round(cmToLength(cm, weightUnit) * 10) / 10);
  }

  function validateMeasurement(cm) {
    return cm > 0 && cm <= MAX_MEASUREMENT_CM ? "" : "error.measurement";
  }

  // A copy of the measurements with this one added, replacing any for the same day and name.
  function setMeasurement(measurements, { date, name, cm }) {
    return [...measurements.filter((m) => !(m.date === date && m.name === name)), { date, name, cm }];
  }

  // The measurements to offer in the list: all of them, except an unsided one nobody has a reading for,
  // followed by the ones the user made up (customNames), alphabetically.
  function measurementChoices(measurements, customNames = []) {
    const builtIn = MEASUREMENTS.filter((name) => !UNSIDED_MEASUREMENTS.includes(name) || measurements.some((m) => m.name === name));
    return [...builtIn, ...[...customNames].sort((a, b) => a.localeCompare(b))];
  }

  // Measurements the user adds themselves are lengths too, saved by name next to the built-in ones.
  const CUSTOM_MEASUREMENT_MAX_LENGTH = 30;

  // The error key for a new or renamed custom measurement name, or "" if it is fine. `shownNames` are the
  // built-in names as they appear on screen (in every language), so none of them can be copied; `ignore`
  // is the name being renamed, which may keep its own spelling.
  function validateCustomMeasurementName(name, customNames, shownNames, ignore = "") {
    const clean = normalizeName(name);
    if (!clean) return "error.measureName";
    if (clean.length > CUSTOM_MEASUREMENT_MAX_LENGTH) return "error.measureNameLong";
    const lower = clean.toLowerCase();
    const taken = [...MEASUREMENTS, ...shownNames, ...customNames.filter((existing) => existing !== ignore)];
    return taken.some((existing) => existing.toLowerCase() === lower) ? "error.measureNameTaken" : "";
  }

  // Keeps only valid saved custom names: clean text within the length limit, none repeated or built in.
  function sanitizeCustomMeasurements(saved) {
    const names = [];
    if (!Array.isArray(saved)) return names;
    for (const entry of saved) {
      if (typeof entry !== "string") continue;
      const clean = normalizeName(entry);
      const lower = clean.toLowerCase();
      if (!clean || clean.length > CUSTOM_MEASUREMENT_MAX_LENGTH) continue;
      if (MEASUREMENTS.some((builtIn) => builtIn.toLowerCase() === lower) || names.some((n) => n.toLowerCase() === lower)) continue;
      names.push(clean);
    }
    return names;
  }

  // A custom measurement under a new name: its readings follow it. Returns the new names and readings.
  function renameCustomMeasurement({ customMeasurements, measurements }, from, to) {
    const name = normalizeName(to);
    return {
      customMeasurements: customMeasurements.map((existing) => (existing === from ? name : existing)),
      measurements: measurements.map((m) => (m.name === from ? { ...m, name } : m)),
    };
  }

  // A custom measurement removed together with all of its readings.
  function deleteCustomMeasurement({ customMeasurements, measurements }, name) {
    return {
      customMeasurements: customMeasurements.filter((existing) => existing !== name),
      measurements: measurements.filter((m) => m.name !== name),
    };
  }

  // The other side of a "LeftArm" or "RightArm" style measurement, or null for one with no sides.
  function otherSide(name) {
    if (name.startsWith("Left")) return `Right${name.slice(4)}`;
    if (name.startsWith("Right")) return `Left${name.slice(5)}`;
    return null;
  }

  // How the latest left and right readings of a pair compare, in cm: { bigger: "left" | "right" | "same",
  // cm }. Null if the measurement has no sides or either side has no reading yet.
  function leftRightGap(measurements, name) {
    const other = otherSide(name);
    if (!other || !MEASUREMENTS.includes(other)) return null;
    const latest = (side) => measurementSeries(measurements, side).pop();
    const mine = latest(name);
    const theirs = latest(other);
    if (!mine || !theirs) return null;
    const left = name.startsWith("Left") ? mine.value : theirs.value;
    const right = name.startsWith("Left") ? theirs.value : mine.value;
    const cm = Math.abs(right - left);
    return { bigger: cm === 0 ? "same" : right > left ? "right" : "left", cm };
  }

  // One measurement over time, oldest first.
  function measurementSeries(measurements, name) {
    return measurements
      .filter((m) => m.name === name)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((m) => ({ date: m.date, value: m.cm }));
  }

  // Keeps only valid saved measurements.
  function sanitizeMeasurements(saved, customNames = []) {
    if (!Array.isArray(saved)) return [];
    return saved.filter(
      (m) => m && (MEASUREMENTS.includes(m.name) || customNames.includes(m.name)) && DATE_PATTERN.test(m.date) && typeof m.cm === "number" && validateMeasurement(m.cm) === "",
    );
  }

  const NOTE_MAX_LENGTH = 1000;

  // Notes are kept as { "2026-10-11": "text" }, one per day. An empty note removes that day's note.
  const NOTE_EXCERPT_LENGTH = 40;

  // The start of a note, for showing on a card.
  function noteExcerpt(text) {
    const clean = normalizeName(text);
    return clean.length > NOTE_EXCERPT_LENGTH ? `${clean.slice(0, NOTE_EXCERPT_LENGTH)}…` : clean;
  }

  function setNote(notes, date, text) {
    const clean = text.trim().slice(0, NOTE_MAX_LENGTH);
    const updated = { ...notes };
    if (clean) updated[date] = clean;
    else delete updated[date];
    return updated;
  }

  // Keeps only valid saved notes: a real date, with some text.
  function sanitizeNotes(saved) {
    const notes = {};
    if (!saved || typeof saved !== "object") return notes;
    for (const [date, text] of Object.entries(saved)) {
      if (DATE_PATTERN.test(date) && typeof text === "string" && text.trim()) notes[date] = text.trim().slice(0, NOTE_MAX_LENGTH);
    }
    return notes;
  }

  // ---------- Diet: a calorie target from your details and goal, checked against your bodyweight trend ----------

  // How much more than your resting needs you burn in a day, by how active you are.
  const ACTIVITY_LEVELS = { sedentary: 1.2, light: 1.375, active: 1.55, veryActive: 1.725 };
  const DIET_GOALS = ["bulk", "cut", "maintain"];
  // The three paces to choose from (slow, steady, fast), in pounds of bodyweight per week.
  const PACE_LB_PER_WEEK = { bulk: [0.25, 0.5, 1], cut: [0.5, 1, 1.5], maintain: [0] };
  // About 3,500 calories is a pound of bodyweight change, a common rule of thumb.
  const KCAL_PER_LB = 3500;
  // The least a target is allowed to be before the app warns about it.
  const MIN_TARGET_CALORIES = { male: 1500, female: 1200 };
  // Protein per pound of bodyweight: a middle value of the usual 0.7 to 1 g range for lifters.
  const PROTEIN_G_PER_LB = 0.8;
  const MIN_AGE = 14;
  const MAX_AGE = 100;
  const MIN_HEIGHT_CM = 100;
  const MAX_HEIGHT_CM = 250;
  // The most one weekly check may suggest changing the target by.
  const MAX_ADJUSTMENT = 500;
  // How far back the bodyweight trend looks, and the least it needs to say anything.
  const TREND_DAYS = 21;
  const TREND_MIN_ENTRIES = 3;
  const TREND_MIN_SPAN_DAYS = 10;

  const DEFAULT_DIET = { age: null, heightCm: null, activity: "light", goal: "maintain", pace: 1, adjust: 0 };

  // Keeps only valid saved diet details, filling in the defaults for anything missing or wrong.
  function sanitizeDiet(saved) {
    const diet = { ...DEFAULT_DIET };
    if (!saved || typeof saved !== "object") return diet;
    if (Number.isInteger(saved.age) && saved.age >= MIN_AGE && saved.age <= MAX_AGE) diet.age = saved.age;
    if (typeof saved.heightCm === "number" && saved.heightCm >= MIN_HEIGHT_CM && saved.heightCm <= MAX_HEIGHT_CM) diet.heightCm = saved.heightCm;
    if (Object.prototype.hasOwnProperty.call(ACTIVITY_LEVELS, saved.activity)) diet.activity = saved.activity;
    if (DIET_GOALS.includes(saved.goal)) diet.goal = saved.goal;
    if (Number.isInteger(saved.pace) && saved.pace >= 0 && saved.pace < PACE_LB_PER_WEEK[diet.goal].length) diet.pace = saved.pace;
    if (typeof saved.adjust === "number" && Math.abs(saved.adjust) <= 2 * MAX_ADJUSTMENT) diet.adjust = Math.round(saved.adjust);
    return diet;
  }

  // The error key for an age as typed (whole years), or "" if it is fine.
  function validateAge(age) {
    return Number.isInteger(age) && age >= MIN_AGE && age <= MAX_AGE ? "" : "error.age";
  }

  // A height in centimetres as whole feet and inches (inches to one decimal): 177.8 cm is 5 ft 10 in.
  function cmToFeetInches(cm) {
    const totalInches = Math.round((cm / CM_PER_INCH) * 10) / 10;
    let feet = Math.floor(totalInches / 12);
    let inches = Math.round((totalInches - feet * 12) * 10) / 10;
    if (inches >= 12) {
      feet += 1;
      inches = 0;
    }
    return { feet, inches };
  }

  // Feet and inches as centimetres. Inches may be left out; a height given only in inches also works.
  function feetInchesToCm(feet, inches) {
    return ((feet || 0) * 12 + (inches || 0)) * CM_PER_INCH;
  }

  // The error key for a height in centimetres, or "" if it is fine.
  function validateHeight(cm) {
    return cm >= MIN_HEIGHT_CM && cm <= MAX_HEIGHT_CM ? "" : "error.height";
  }

  // Calories a day you need just to stay alive (Mifflin-St Jeor): from weight in kg, height in cm and age.
  function restingCalories(sex, weightKg, heightCm, age) {
    return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === "male" ? 5 : -161);
  }

  // Pounds of bodyweight per week the goal aims for: positive to gain, negative to lose, 0 to stay the same.
  function goalRate(diet) {
    const rate = PACE_LB_PER_WEEK[diet.goal][diet.pace] || 0;
    return diet.goal === "cut" ? -rate : rate;
  }

  const roundTo = (value, step) => Math.round(value / step) * step;

  // The daily plan for these details and the latest bodyweight (pounds): maintenance calories, what the goal
  // adds or takes away, any adjustment applied from a weekly check, the resulting target and the protein.
  // Returns null until the sex, age and height are filled in and there is a bodyweight.
  function calorieTarget(diet, sex, weightLb) {
    if (!(sex === "male" || sex === "female") || !diet.age || !diet.heightCm || !(weightLb > 0)) return null;
    const maintenance = roundTo(restingCalories(sex, weightLb / LB_PER_KG, diet.heightCm, diet.age) * ACTIVITY_LEVELS[diet.activity], 10);
    const goalChange = roundTo((goalRate(diet) * KCAL_PER_LB) / 7, 10);
    const target = roundTo(maintenance + goalChange + diet.adjust, 10);
    const floor = MIN_TARGET_CALORIES[sex];
    return { maintenance, goalChange, adjust: diet.adjust, target, protein: Math.round(weightLb * PROTEIN_G_PER_LB), floor, belowFloor: target < floor };
  }

  // How fast bodyweight has been changing over the last few weeks: { perWeek, count, days } in pounds per
  // week, from a straight line fitted through the readings. Null when there are too few readings spread over
  // too few days to say anything.
  function weightTrend(bodyweights, today) {
    const recent = bodyweights.filter((b) => daysBetween(b.date, today) >= 0 && daysBetween(b.date, today) <= TREND_DAYS).sort((a, b) => a.date.localeCompare(b.date));
    if (recent.length < TREND_MIN_ENTRIES) return null;
    const first = recent[0].date;
    const span = daysBetween(first, recent[recent.length - 1].date);
    if (span < TREND_MIN_SPAN_DAYS) return null;
    const xs = recent.map((b) => daysBetween(first, b.date));
    const meanX = xs.reduce((sum, x) => sum + x, 0) / xs.length;
    const meanY = recent.reduce((sum, b) => sum + b.weight, 0) / recent.length;
    const slope = xs.reduce((sum, x, i) => sum + (x - meanX) * (recent[i].weight - meanY), 0) / xs.reduce((sum, x) => sum + (x - meanX) ** 2, 0);
    return { perWeek: slope * 7, count: recent.length, days: span, from: first, to: recent[recent.length - 1].date };
  }

  // The average calories a day eaten from one date to another, both included, counting only days where some
  // food had calories entered: { average, days } with days the number of such days. Null when there are none.
  function averageCalories(meals, from, to) {
    const totals = [];
    for (let offset = 0; offset <= daysBetween(from, to); offset += 1) {
      const day = new Date(`${from}T00:00:00`);
      day.setDate(day.getDate() + offset);
      const calories = dayCalories(meals, toDateString(day));
      if (calories !== null) totals.push(calories);
    }
    return totals.length === 0 ? null : { average: Math.round(totals.reduce((sum, value) => sum + value, 0) / totals.length), days: totals.length };
  }

  // Compares the real weekly change with the goal's. Returns { status: "onTrack" } or { status: "adjust",
  // change } where change is calories a day to add (positive) or take away (negative), in steps of 50 and
  // never more than MAX_ADJUSTMENT. Within 100 calories a day of the goal counts as on track.
  function adjustmentSuggestion(goalPerWeek, actualPerWeek) {
    const wanted = ((goalPerWeek - actualPerWeek) * KCAL_PER_LB) / 7;
    if (Math.abs(wanted) < 100) return { status: "onTrack" };
    return { status: "adjust", change: Math.max(-MAX_ADJUSTMENT, Math.min(MAX_ADJUSTMENT, roundTo(wanted, 50))) };
  }

  const BACKUP_APP = "one-workout-a-day";
  const BACKUP_VERSION = 1;
  const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

  // Wraps the saved data in a labelled file so a restore can tell it is really one of ours.
  function makeBackup(data, exportedAt) {
    return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt, data };
  }

  // Reads the text of a backup file. Returns { data, exportedAt } or { error } with a message key.
  // Only the workouts and bodyweights are checked closely; the rest is cleaned up when it is loaded.
  function parseBackup(text) {
    let backup;
    try {
      backup = JSON.parse(text);
    } catch (error) {
      return { error: "error.backupFile" };
    }
    if (!backup || backup.app !== BACKUP_APP || !backup.data) return { error: "error.backupFile" };
    if (backup.version > BACKUP_VERSION) return { error: "error.backupNewer" };
    const { entries, bodyweights } = backup.data;
    if (!Array.isArray(entries) || !Array.isArray(bodyweights)) return { error: "error.backupFile" };
    const entriesOk = entries.every(
      (e) => e && typeof e.exercise === "string" && DATE_PATTERN.test(e.date) && typeof e.weight === "number" && validateEntry(e) === "",
    );
    const bodyweightsOk = bodyweights.every((b) => b && DATE_PATTERN.test(b.date) && b.weight > 0);
    if (!entriesOk || !bodyweightsOk) return { error: "error.backupFile" };
    return { data: backup.data, exportedAt: backup.exportedAt };
  }

  // Joins two notes for the same day, unless the first already contains the second (so merging the
  // same backup again changes nothing). Kept within the usual length limit.
  function joinNotes(mine, theirs) {
    if (mine.includes(theirs)) return mine;
    return `${mine}\n${theirs}`.slice(0, NOTE_MAX_LENGTH);
  }

  // Merges a backup (`theirs`) into the data on this device (`mine`), both already cleaned up as saved
  // data. Everything on this device stays, and anything it lacks is added. Where both have something for
  // the same thing (a bodyweight or measurement on one day, a routine, a custom exercise's group), this
  // device wins; notes for the same day are joined. Settings always stay as they are here.
  // Returns { data, counts } where counts is how much was added: sets, bodyweights, measurements,
  // routines, notes (added or joined) and exercises (custom ones). A set deleted on this device comes
  // back if the backup still has it, since a backup does not record deletions.
  function mergeBackup(mine, theirs) {
    const have = (items, same) => (item) => items.some((existing) => same(existing, item));
    const addedBy = (mineItems, theirItems, same) => theirItems.filter((item) => !have(mineItems, same)(item));

    const mySetIds = new Set(mine.entries.map((entry) => entry.id));
    const newSets = theirs.entries.filter((entry) => !mySetIds.has(entry.id));
    const newBodyweights = addedBy(mine.bodyweights, theirs.bodyweights, (a, b) => a.date === b.date);
    const newMeasurements = addedBy(mine.measurements, theirs.measurements, (a, b) => a.date === b.date && a.name === b.name);
    const newRoutines = addedBy(mine.routines, theirs.routines, (a, b) => a.id === b.id);
    const newMeals = addedBy(mine.meals || [], theirs.meals || [], (a, b) => a.id === b.id);
    const favoriteMeals = (theirs.favoriteMeals || []).reduce(
      (favorites, favorite) => (favorites.some((known) => known.name.toLowerCase() === favorite.name.toLowerCase()) ? favorites : [...favorites, favorite]),
      mine.favoriteMeals || []
    );
    const water = { ...(theirs.water || {}), ...(mine.water || {}) };
    const foodLibrary = (theirs.foodLibrary || []).reduce((library, food) => (library.some((known) => known.name.toLowerCase() === food.name.toLowerCase()) ? library : [...library, food]), mine.foodLibrary || []);

    const notes = { ...mine.notes };
    let notesChanged = 0;
    for (const [date, text] of Object.entries(theirs.notes)) {
      const joined = notes[date] === undefined ? text : joinNotes(notes[date], text);
      if (joined !== notes[date]) {
        notes[date] = joined;
        notesChanged += 1;
      }
    }

    const missingKeys = (mineMap, theirMap) => Object.keys(theirMap).filter((key) => !(key in mineMap));
    const myMeasureNames = mine.customMeasurements || [];
    const customMeasurements = [...myMeasureNames];
    for (const name of theirs.customMeasurements || []) {
      if (!customMeasurements.some((existing) => existing.toLowerCase() === name.toLowerCase())) customMeasurements.push(name);
    }
    const newExercises = missingKeys(mine.customExercises, theirs.customExercises);
    const customExercises = { ...mine.customExercises };
    for (const name of newExercises) customExercises[name] = theirs.customExercises[name];
    const exerciseNotes = { ...mine.exerciseNotes };
    for (const name of missingKeys(mine.exerciseNotes, theirs.exerciseNotes)) exerciseNotes[name] = theirs.exerciseNotes[name];

    let routineSwaps = mine.routineSwaps;
    for (const [date, routines] of Object.entries(theirs.routineSwaps)) {
      for (const [routineId, positions] of Object.entries(routines)) {
        for (const [index, exercise] of Object.entries(positions)) {
          if (!(((routineSwaps[date] || {})[routineId] || {})[index] !== undefined)) {
            routineSwaps = setRoutineSwap(routineSwaps, date, routineId, index, exercise);
          }
        }
      }
    }

    return {
      data: {
        ...mine,
        entries: [...mine.entries, ...newSets],
        bodyweights: [...mine.bodyweights, ...newBodyweights],
        measurements: [...mine.measurements, ...newMeasurements],
        routines: [...mine.routines, ...newRoutines],
        meals: [...(mine.meals || []), ...newMeals],
        foodLibrary,
        water,
        favoriteMeals,
        notes,
        customExercises,
        customMeasurements,
        exerciseNotes,
        barbellExercises: { ...theirs.barbellExercises, ...mine.barbellExercises },
        routineSwaps,
        // This device's program stays; one is taken from the backup only when this device has none.
        program: mine.program || theirs.program || null,
      },
      counts: {
        sets: newSets.length,
        bodyweights: newBodyweights.length,
        measurements: newMeasurements.length,
        routines: newRoutines.length,
        meals: newMeals.length,
        notes: notesChanged,
        exercises: newExercises.length,
      },
    };
  }

  // ---------- Diet: meals, each made of foods with a category and carbs in grams ----------

  const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"];
  const FOOD_CATEGORIES = ["protein", "carb", "vegetable", "fat", "other"];
  const FOOD_NAME_MAX_LENGTH = 60;
  const MAX_FOOD_CARBS = 1000;
  const MAX_FOOD_CALORIES = 5000;
  const MAX_FOOD_PROTEIN = 500;
  const MAX_FOOD_FAT = 500;
  const MAX_FOOD_GRAMS = 10000;

  // Checks one food typed into a meal. carbs is grams, or null when left blank (counted as 0); calories,
  // protein and fat are optional, and null when left blank.
  function validateFood({ name, carbs, calories = null, protein = null, fat = null, grams = null }) {
    const clean = normalizeName(name);
    if (!clean) return "error.foodName";
    if (clean.length > FOOD_NAME_MAX_LENGTH) return "error.foodNameLong";
    if (carbs !== null && !(carbs >= 0 && carbs <= MAX_FOOD_CARBS)) return "error.foodCarbs";
    if (calories !== null && !(calories >= 0 && calories <= MAX_FOOD_CALORIES)) return "error.foodCalories";
    if (protein !== null && !(protein >= 0 && protein <= MAX_FOOD_PROTEIN)) return "error.foodProtein";
    if (fat !== null && !(fat >= 0 && fat <= MAX_FOOD_FAT)) return "error.foodFat";
    if (grams !== null && !(grams > 0 && grams <= MAX_FOOD_GRAMS)) return "error.foodAmount";
    return "";
  }

  // A saved food may leave calories, protein and fat out; if they are there they must be sensible numbers.
  const isValidOptional = (value, max) => value === undefined || (typeof value === "number" && value >= 0 && value <= max);

  const isValidFood = (food) =>
    Boolean(food) &&
    typeof food.name === "string" &&
    validateFood({ name: food.name, carbs: food.carbs }) === "" &&
    typeof food.carbs === "number" &&
    FOOD_CATEGORIES.includes(food.category) &&
    isValidOptional(food.calories, MAX_FOOD_CALORIES) &&
    isValidOptional(food.protein, MAX_FOOD_PROTEIN) &&
    isValidOptional(food.fat, MAX_FOOD_FAT) &&
    (food.grams === undefined || (typeof food.grams === "number" && food.grams > 0 && food.grams <= MAX_FOOD_GRAMS));

  // A food as it is saved: name, category and carbs, plus calories, protein, fat and the amount in grams when
  // they were entered. The numbers are for that amount.
  const foodFields = ({ name, category, carbs, calories, protein, fat, grams }) => ({
    name: normalizeName(name),
    category,
    carbs,
    ...(calories === undefined || calories === null ? {} : { calories }),
    ...(protein === undefined || protein === null ? {} : { protein }),
    ...(fat === undefined || fat === null ? {} : { fat }),
    ...(grams === undefined || grams === null ? {} : { grams }),
  });

  // A saved food's numbers for another amount in grams, scaled from the amount it was saved with: carbs and
  // fat and protein to a tenth, calories to a whole number, and null for a number the food never had. Null
  // altogether when the food was saved without an amount (nothing to scale from) or the amount is not above 0.
  function scaleFood(food, grams) {
    if (!(food.grams > 0) || !(grams > 0)) return null;
    const factor = grams / food.grams;
    const scaled = (value, round) => (typeof value === "number" ? round(value * factor) : null);
    const toTenth = (value) => Math.round(value * 10) / 10;
    return { carbs: scaled(food.carbs, toTenth), calories: scaled(food.calories, Math.round), protein: scaled(food.protein, toTenth), fat: scaled(food.fat, toTenth) };
  }

  const roundToTenth = (value) => Math.round(value * 10) / 10;

  // The day before a date, as a date string.
  function dayBefore(date) {
    const day = new Date(`${date}T00:00:00`);
    day.setDate(day.getDate() - 1);
    return toDateString(day);
  }

  // The meals from one day as new meals on another day: same type and foods, each with its own id.
  // newIdBase makes the ids (they only need to differ from every other meal's).
  function copyMealsToDay(meals, fromDate, toDate, newIdBase) {
    return meals
      .filter((meal) => meal.date === fromDate)
      .map((meal, index) => ({ ...meal, id: `${newIdBase}-${index}`, date: toDate, foods: meal.foods.map((food) => ({ ...food })) }));
  }

  const MAX_MEAL_NOTE_LENGTH = 200;

  // A note typed for a meal, trimmed and cut to the longest allowed. Empty when there is nothing to keep.
  function cleanMealNote(text) {
    return typeof text === "string" ? text.trim().slice(0, MAX_MEAL_NOTE_LENGTH) : "";
  }

  // The meals with one replaced by a new type, foods and note; it keeps its id and its day. An empty note is
  // not kept. An unknown id changes nothing.
  function replaceMeal(meals, id, { type, foods, note = "" }) {
    const kept = cleanMealNote(note);
    return meals.map((meal) => {
      if (meal.id !== id) return meal;
      const replaced = { ...meal, type, foods };
      delete replaced.note;
      return kept ? { ...replaced, note: kept } : replaced;
    });
  }

  // How close to the calorie target a day must be to count as on target: within this share of it, either side.
  const ON_TARGET_TOLERANCE = 0.1;

  // How many of the days (from nutrientByDay) were on target. A day with no calories entered (null) is not.
  function daysOnTarget(days, target) {
    return days.filter((day) => day.value !== null && Math.abs(day.value - target) <= target * ON_TARGET_TOLERANCE).length;
  }

  const CHART_NUTRIENTS = ["carbs", "protein", "calories", "fat"];

  // How much of one nutrient ("carbs", "protein", "calories" or "fat") was eaten on each of the last `days` days
  // up to endDate, oldest first. Carbs are 0 on a day without meals; the others are null on a day where no food
  // had them entered, so a day that was never counted does not look like a day of eating none.
  function nutrientByDay(meals, endDate, days, nutrient) {
    const dayTotal = { carbs: dayCarbs, protein: dayProtein, calories: dayCalories, fat: dayFat }[nutrient];
    const end = new Date(`${endDate}T00:00:00`);
    return Array.from({ length: days }, (_, index) => {
      const day = new Date(end);
      day.setDate(day.getDate() - (days - 1 - index));
      const date = toDateString(day);
      return { date, value: dayTotal(meals, date) };
    });
  }

  // How many days back the training vs rest day comparison looks.
  const EATING_DAYS = 30;

  // What was eaten on average per day over the last `days` days up to `endDate`, split into training days (a
  // day with a logged working set) and rest days. Only days with at least one meal logged count, so a day that
  // was never logged does not pull an average down, and a nutrient is averaged over the days where some food had
  // it entered. Returns { training, rest }, each { days, carbs, protein, calories, fat }: days is how many logged
  // days of that kind there were, and each nutrient is a whole-number average or null when no day had it.
  function eatingByDayKind(entries, meals, endDate, days) {
    const workoutDates = new Set(workingSets(entries).map((entry) => entry.date));
    const mealDates = new Set(meals.map((meal) => meal.date));
    const series = Object.fromEntries(CHART_NUTRIENTS.map((nutrient) => [nutrient, nutrientByDay(meals, endDate, days, nutrient)]));
    const dayIndexes = { training: [], rest: [] };
    series.carbs.forEach(({ date }, index) => {
      if (mealDates.has(date)) dayIndexes[workoutDates.has(date) ? "training" : "rest"].push(index);
    });
    const summary = (indexes) => {
      const result = { days: indexes.length };
      for (const nutrient of CHART_NUTRIENTS) {
        const values = indexes.map((index) => series[nutrient][index].value).filter((value) => value !== null);
        result[nutrient] = values.length > 0 ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
      }
      return result;
    };
    return { training: summary(dayIndexes.training), rest: summary(dayIndexes.rest) };
  }

  const MAX_PROTEIN_GOAL = 500;

  // Checks a daily protein goal in grams. null means no goal of your own (the Plan's target is used), which is allowed.
  function validateProteinGoal(goal) {
    return goal === null || (goal >= 1 && goal <= MAX_PROTEIN_GOAL) ? "" : "error.proteinGoal";
  }

  const sanitizeProteinGoal = (saved) => (typeof saved === "number" && validateProteinGoal(saved) === "" ? saved : null);

  const MAX_CARB_GOAL = 2000;

  // Checks a daily carbs goal in grams. null means no goal, which is allowed.
  function validateCarbGoal(goal) {
    return goal === null || (goal >= 1 && goal <= MAX_CARB_GOAL) ? "" : "error.carbGoal";
  }

  const sanitizeCarbGoal = (saved) => (typeof saved === "number" && validateCarbGoal(saved) === "" ? saved : null);

  // How what was eaten compares with a goal: { left } still to eat, or { over } past it. Null when there is no goal.
  function goalStatus(goal, eaten) {
    if (goal === null) return null;
    const difference = roundToTenth(goal - eaten);
    return difference >= 0 ? { left: difference } : { over: -difference };
  }

  function mealCarbs(meal) {
    return roundToTenth(meal.foods.reduce((sum, food) => sum + food.carbs, 0));
  }

  function dayCarbs(meals, date) {
    return roundToTenth(meals.filter((meal) => meal.date === date).reduce((sum, meal) => sum + mealCarbs(meal), 0));
  }

  // The total of calories, protein or fat over some foods, or null when none of them has the number entered.
  function sumOptional(foods, field) {
    const entered = foods.filter((food) => typeof food[field] === "number");
    return entered.length === 0 ? null : roundToTenth(entered.reduce((sum, food) => sum + food[field], 0));
  }

  const mealCalories = (meal) => sumOptional(meal.foods, "calories");
  const mealProtein = (meal) => sumOptional(meal.foods, "protein");
  const mealFat = (meal) => sumOptional(meal.foods, "fat");
  const dayFoods = (meals, date) => meals.filter((meal) => meal.date === date).flatMap((meal) => meal.foods);
  const dayCalories = (meals, date) => sumOptional(dayFoods(meals, date), "calories");
  const dayProtein = (meals, date) => sumOptional(dayFoods(meals, date), "protein");
  const dayFat = (meals, date) => sumOptional(dayFoods(meals, date), "fat");

  const CALORIES_PER_GRAM = 4;
  const CALORIES_PER_GRAM_OF_FAT = 9;

  // Where a day's calories come from, as whole percents that add up to 100: { carbs, protein, other }, with
  // fat between protein and other when fat was entered (fat is null or left out otherwise, and then it stays
  // part of other). Carbs and protein are 4 calories a gram and fat is 9; other is what the entered calories
  // leave over. Null when no calories were entered, since there is then nothing to split. If the grams
  // entered add up to more calories than the calories entered, the split is of those alone.
  function macroSplit(carbs, protein, calories, fat = null) {
    if (calories === null || !(calories > 0)) return null;
    const carbCalories = carbs * CALORIES_PER_GRAM;
    const proteinCalories = (protein || 0) * CALORIES_PER_GRAM;
    const fatCalories = (fat || 0) * CALORIES_PER_GRAM_OF_FAT;
    const total = Math.max(calories, carbCalories + proteinCalories + fatCalories);
    const carbShare = Math.round((carbCalories / total) * 100);
    const proteinShare = Math.min(Math.round((proteinCalories / total) * 100), 100 - carbShare);
    const fatShare = Math.min(Math.round((fatCalories / total) * 100), 100 - carbShare - proteinShare);
    const other = 100 - carbShare - proteinShare - fatShare;
    return fat === null
      ? { carbs: carbShare, protein: proteinShare, other }
      : { carbs: carbShare, protein: proteinShare, fat: fatShare, other };
  }

  // The remembered foods with this one added, replacing an earlier one with the same name (any capitals),
  // so the next meal starts from the latest category and carbs typed for it.
  function rememberFood(foodLibrary, food) {
    const name = normalizeName(food.name);
    const others = foodLibrary.filter((known) => known.name.toLowerCase() !== name.toLowerCase());
    return [...others, foodFields({ ...food, name })];
  }

  // Keeps only valid remembered foods, one per name.
  function sanitizeFoodLibrary(saved) {
    if (!Array.isArray(saved)) return [];
    return saved.filter(isValidFood).reduce((library, food) => rememberFood(library, food), []);
  }

  // Keeps only valid saved meals: a known type, a real date, and at least one valid food.
  function sanitizeMeals(saved) {
    if (!Array.isArray(saved)) return [];
    return saved
      .filter(
        (meal) =>
          meal &&
          typeof meal.id === "string" &&
          DATE_PATTERN.test(meal.date) &&
          MEAL_TYPES.includes(meal.type) &&
          Array.isArray(meal.foods) &&
          meal.foods.length > 0 &&
          meal.foods.every(isValidFood)
      )
      .map((meal) => ({
        id: meal.id,
        date: meal.date,
        type: meal.type,
        foods: meal.foods.map(foodFields),
        ...(cleanMealNote(meal.note) ? { note: cleanMealNote(meal.note) } : {}),
      }));
  }

  // ---------- Water: glasses drunk per day, with an optional daily goal ----------

  const MAX_WATER_GLASSES = 30;

  // The water record with some glasses added to (or, if negative, taken from) a day. A day never goes below 0
  // or above the maximum, and a day at 0 is left out of the record.
  function changeWater(water, date, change) {
    const count = Math.min(MAX_WATER_GLASSES, Math.max(0, (water[date] || 0) + change));
    const updated = { ...water, [date]: count };
    if (count === 0) delete updated[date];
    return updated;
  }

  // Keeps only valid saved water days: a real date and a whole number of glasses from 1 to the maximum.
  function sanitizeWater(saved) {
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(
      Object.entries(saved).filter(([date, count]) => DATE_PATTERN.test(date) && Number.isInteger(count) && count >= 1 && count <= MAX_WATER_GLASSES)
    );
  }

  // Checks a daily water goal in whole glasses. null means no goal, which is allowed.
  function validateWaterGoal(goal) {
    return goal === null || (Number.isInteger(goal) && goal >= 1 && goal <= MAX_WATER_GLASSES) ? "" : "error.waterGoal";
  }

  const sanitizeWaterGoal = (saved) => (typeof saved === "number" && validateWaterGoal(saved) === "" ? saved : null);

  // ---------- Weekly workout goal: how many days a week to train, 1 to 7 ----------

  const MAX_WEEKLY_GOAL = 7;

  function validateWeeklyGoal(goal) {
    return Number.isInteger(goal) && goal >= 1 && goal <= MAX_WEEKLY_GOAL ? "" : "error.weeklyGoal";
  }

  const sanitizeWeeklyGoal = (saved) => (typeof saved === "number" && validateWeeklyGoal(saved) === "" ? saved : null);

  // ---------- Favorite meals: a whole meal saved under a name, to add to any day in one tap ----------

  const MAX_FAVORITE_NAME = 40;

  // A name for a favorite to start from: the meal's foods, cut to fit.
  function defaultFavoriteName(meal) {
    return normalizeName(meal.foods.map((food) => food.name).join(", ")).slice(0, MAX_FAVORITE_NAME);
  }

  // The favorites with this meal added under a name. A favorite with the same name (any capitals) is replaced.
  function saveFavoriteMeal(favorites, name, meal, id) {
    const cleaned = normalizeName(name).slice(0, MAX_FAVORITE_NAME);
    const others = favorites.filter((favorite) => favorite.name.toLowerCase() !== cleaned.toLowerCase());
    return [...others, { id, name: cleaned, type: meal.type, foods: meal.foods.map(foodFields) }];
  }

  // A favorite as a new meal on a date.
  function mealFromFavorite(favorite, date, id) {
    return { id, date, type: favorite.type, foods: favorite.foods.map((food) => ({ ...food })) };
  }

  // Keeps only valid saved favorites: a name, a known type and at least one valid food, one per name.
  function sanitizeFavoriteMeals(saved) {
    if (!Array.isArray(saved)) return [];
    return saved
      .filter(
        (favorite) =>
          favorite &&
          typeof favorite.id === "string" &&
          typeof favorite.name === "string" &&
          normalizeName(favorite.name) !== "" &&
          MEAL_TYPES.includes(favorite.type) &&
          Array.isArray(favorite.foods) &&
          favorite.foods.length > 0 &&
          favorite.foods.every(isValidFood)
      )
      .reduce((favorites, favorite) => saveFavoriteMeal(favorites, favorite.name, favorite, favorite.id), []);
  }

  // Runs of the same weight and reps in a row become one item with a count, so three sets of 140x8
  // can be written once: [{ weight: 140, reps: 8, count: 3 }].
  function groupRepeatedSets(sets) {
    const groups = [];
    for (const set of sets) {
      const previous = groups[groups.length - 1];
      if (previous && previous.weight === set.weight && previous.reps === set.reps) previous.count += 1;
      else groups.push({ weight: set.weight, reps: set.reps, count: 1 });
    }
    return groups;
  }

  return {
    changeWater,
    sanitizeWater,
    validateWaterGoal,
    sanitizeWaterGoal,
    MAX_WEEKLY_GOAL,
    validateWeeklyGoal,
    sanitizeWeeklyGoal,
    macroSplit,
    defaultFavoriteName,
    saveFavoriteMeal,
    mealFromFavorite,
    sanitizeFavoriteMeals,
    sanitizeSampleWater,
    sanitizeSampleSettings,
    ACTIVITY_LEVELS,
    DIET_GOALS,
    PACE_LB_PER_WEEK,
    MAX_ADJUSTMENT,
    DEFAULT_DIET,
    sanitizeDiet,
    MEAL_TYPES,
    FOOD_CATEGORIES,
    validateFood,
    validateCarbGoal,
    sanitizeCarbGoal,
    goalStatus,
    mealCarbs,
    mealCalories,
    mealProtein,
    mealFat,
    dayFat,
    dayCalories,
    dayProtein,
    foodFields,
    scaleFood,
    MAX_FOOD_GRAMS,
    dayCarbs,
    validateProteinGoal,
    sanitizeProteinGoal,
    averageCalories,
    cleanMealNote,
    nutrientByDay,
    daysOnTarget,
    ON_TARGET_TOLERANCE,
    dayBefore,
    copyMealsToDay,
    CHART_NUTRIENTS,
    EATING_DAYS,
    eatingByDayKind,
    replaceMeal,
    rememberFood,
    sanitizeFoodLibrary,
    sanitizeMeals,
    validateAge,
    validateHeight,
    cmToFeetInches,
    feetInchesToCm,
    restingCalories,
    goalRate,
    calorieTarget,
    weightTrend,
    adjustmentSuggestion,
    mergeBackup,
    offlineStatus,
    BARBELL_EXERCISES,
    usesBarbell,
    sanitizeBarbellExercises,
    EXERCISE_NOTE_MAX_LENGTH,
    setExerciseNote,
    sanitizeExerciseNotes,
    PLATES,
    workingSets,
    warmupSets,
    BARS,
    DEFAULT_BARS,
    platesPerSide,
    sanitizeBarWeights,
    STRENGTH_LEVELS,
    STRENGTH_LIFTS,
    STRENGTH_SEXES,
    strengthThresholds,
    strengthLevel,
    latestBodyweight,
    MEASUREMENTS,
    UNSIDED_MEASUREMENTS,
    measurementChoices,
    CUSTOM_MEASUREMENT_MAX_LENGTH,
    validateCustomMeasurementName,
    sanitizeCustomMeasurements,
    renameCustomMeasurement,
    deleteCustomMeasurement,
    leftRightGap,
    lengthUnitFor,
    lengthToCm,
    formatLength,
    validateMeasurement,
    setMeasurement,
    measurementSeries,
    sanitizeMeasurements,
    monthCells,
    weekStartOf,
    currentWeeklyStreak,
    weekAtAGlance,
    ditherDots,
    weeklyVolume,
    lowVolumeGroups,
    monthlyRecap,
    personalRecords,
    NEW_RECORD_DAYS,
    VOLUME_RANGE,
    VOLUME_WEEKS,
    NOTE_MAX_LENGTH,
    setNote,
    noteExcerpt,
    sanitizeNotes,
    MUSCLE_GROUPS,
    DEFAULT_EXERCISES,
    STALL_DAYS,
    MIN_SESSIONS_TO_JUDGE,
    demoUrl,
    makeBackup,
    parseBackup,
    fromLb,
    toLb,
    formatWeight,
    toDateString,
    daysBetween,
    normalizeName,
    findKnownExercise,
    parseTargets,
    sanitizeTargets,
    routineProgress,
    routineSlots,
    setRoutineSwap,
    sanitizeRoutineSwaps,
    FEELS,
    setFeel,
    sanitizeEntryFeel,
    sanitizeProgram,
    STARTER_PROGRAMS,
    starterProgram,
    PROGRAM_DELOAD_CHOICES,
    DEFAULT_PROGRAM_DELOAD,
    suggestionHistory,
    validateProgram,
    programStatus,
    completeProgramWorkout,
    removeRoutineFromProgram,
    renameExercise,
    deleteExercise,
    exerciseUsage,
    validateEntry,
    validateStallDays,
    migrateEntries,
    updateSetDetails,
    groupByExercise,
    lastSet,
    validateRoutine,
    sanitizeSupersets,
    keepSupersets,
    supersetPartner,
    validateRestSeconds,
    MIN_REST_SECONDS,
    MAX_REST_SECONDS,
    formatClock,
    validateRepGoal,
    validateWeightJump,
    suggestNext,
    deloadNext,
    DELOAD_PERCENT,
    DEFAULT_REP_GOAL,
    DEFAULT_WEIGHT_JUMPS,
    DEFAULT_APPEARANCE,
    sanitizeAppearance,
    resolveTheme,
    bestWeight,
    isNewRecord,
    recordDates,
    plateauStatus,
    plateauHistory,
    exerciseSeries,
    ONE_REP_MAX_MAX_REPS,
    estimateOneRepMax,
    oneRepMaxSeries,
    bestOneRepMax,
    sampleData,
    withSampleData,
    withoutSampleData,
    hasSampleData,
    groupRepeatedSets,
  };
})();
