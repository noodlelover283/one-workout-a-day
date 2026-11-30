// UI for One Workout a Day. Data lives in this browser's localStorage.
// An address ending in ?storage=name keeps its data under that name, so the screen tests can run the
// app on throwaway data without touching real workouts.
const STORAGE_KEY = (() => {
  const name = new URLSearchParams(location.search).get("storage");
  return name && /^[\w-]{1,40}$/.test(name) ? name : "one-workout-a-day";
})();
const SVG_NS = "http://www.w3.org/2000/svg";
const DEFAULT_REST = { seconds: 90, autoStart: true, sound: true };

let state = loadState();
I18n.setLanguage(state.language);

function loadState() {
  try {
    const loaded = normalizeState(JSON.parse(localStorage.getItem(STORAGE_KEY)));
    if (loaded) return loaded;
  } catch (error) {
    console.warn("Could not read saved workouts; starting fresh.", error);
  }
  return {
    entries: [],
    bodyweights: [],
    customExercises: {},
    stallDays: {},
    unit: "lb",
    routines: [],
    notes: {},
    sex: "",
    barWeight: { ...Logic.DEFAULT_BARS },
    exerciseNotes: {},
    barbellExercises: {},
    routineSwaps: {},
    program: null,
    weeklyGoal: null,
    customMeasurements: [],
    measurements: [],
    meals: [],
    foodLibrary: [],
    favoriteMeals: [],
    sampleWater: [],
    sampleSettings: [],
    water: {},
    waterGoal: null,
    carbGoal: null,
    proteinGoal: null,
    diet: { ...Logic.DEFAULT_DIET },
    tourDone: false,
    section: "workout",
    rest: { ...DEFAULT_REST },
    progression: { repGoal: Logic.DEFAULT_REP_GOAL, jumps: { lb: {}, kg: {} } },
    appearance: { ...Logic.DEFAULT_APPEARANCE },
    language: detectLanguage(),
  };
}

// Fills in anything missing from saved (or restored) data. Returns null if it is not workout data.
function normalizeState(saved) {
  if (!saved || !Array.isArray(saved.entries) || !Array.isArray(saved.bodyweights)) return null;
  const loaded = { customExercises: {}, stallDays: {}, unit: "lb", routines: [], ...saved };
  loaded.notes = Logic.sanitizeNotes(saved.notes);
  loaded.sex = Logic.STRENGTH_SEXES.includes(saved.sex) ? saved.sex : "";
  loaded.barWeight = Logic.sanitizeBarWeights(saved.barWeight);
  loaded.exerciseNotes = Logic.sanitizeExerciseNotes(saved.exerciseNotes);
  loaded.barbellExercises = Logic.sanitizeBarbellExercises(saved.barbellExercises);
  loaded.routineSwaps = Logic.sanitizeRoutineSwaps(saved.routineSwaps);
  loaded.program = Logic.sanitizeProgram(saved.program);
  loaded.weeklyGoal = Logic.sanitizeWeeklyGoal(saved.weeklyGoal);
  loaded.customMeasurements = Logic.sanitizeCustomMeasurements(saved.customMeasurements);
  loaded.measurements = Logic.sanitizeMeasurements(saved.measurements, loaded.customMeasurements);
  loaded.meals = Logic.sanitizeMeals(saved.meals);
  loaded.foodLibrary = Logic.sanitizeFoodLibrary(saved.foodLibrary);
  loaded.favoriteMeals = Logic.sanitizeFavoriteMeals(saved.favoriteMeals);
  loaded.water = Logic.sanitizeWater(saved.water);
  loaded.sampleWater = Logic.sanitizeSampleWater(saved.sampleWater);
  loaded.sampleSettings = Logic.sanitizeSampleSettings(saved.sampleSettings);
  loaded.waterGoal = Logic.sanitizeWaterGoal(saved.waterGoal);
  loaded.carbGoal = Logic.sanitizeCarbGoal(saved.carbGoal);
  loaded.proteinGoal = Logic.sanitizeProteinGoal(saved.proteinGoal);
  loaded.diet = Logic.sanitizeDiet(saved.diet);
  loaded.section = ["diet", "today"].includes(saved.section) ? saved.section : "workout";
  // Anyone with saved data from before the walkthrough existed counts as having seen it.
  loaded.tourDone = saved.tourDone !== false;
  loaded.routines = loaded.routines.map((routine) => {
    if (!routine || !Array.isArray(routine.exercises)) return routine;
    const cleaned = { ...routine, targets: Logic.sanitizeTargets(routine.targets, routine.exercises) };
    if (routine.supersets !== undefined) {
      const supersets = Logic.sanitizeSupersets(routine.supersets, routine.exercises.length);
      if (supersets.length > 0) cleaned.supersets = supersets;
      else delete cleaned.supersets;
    }
    return cleaned;
  });
  loaded.entries = Logic.sanitizeEntryFeel(Logic.migrateEntries(loaded.entries));
  loaded.rest = { ...DEFAULT_REST, ...saved.rest };
  loaded.progression = {
    repGoal: Logic.DEFAULT_REP_GOAL,
    ...saved.progression,
    jumps: { lb: {}, kg: {}, ...(saved.progression && saved.progression.jumps) },
  };
  loaded.appearance = Logic.sanitizeAppearance(saved.appearance);
  loaded.language = I18n.isSupported(saved.language) ? saved.language : detectLanguage();
  return loaded;
}

// First visit: use the browser's preferred language if we have text for it.
function detectLanguage() {
  return I18n.detect(navigator.languages || [navigator.language]);
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    showToast(t("toast.storage"));
  }
}

const $ = (id) => document.getElementById(id);
const t = I18n.t;
const today = () => Logic.toDateString(new Date());
// Every logged set except warm-ups: what records, volume, plateaus and suggestions are worked out from.
const workingEntries = () => Logic.workingSets(state.entries);
const muscleOf = (exercise) => Logic.DEFAULT_EXERCISES[exercise] || state.customExercises[exercise] || "";
const stallDaysOf = (group) => state.stallDays[group] || Logic.STALL_DAYS;
// The weight jump for a muscle group, in the unit currently shown.
const jumpOf = (group) => state.progression.jumps[state.unit][group] || Logic.DEFAULT_WEIGHT_JUMPS[state.unit][group];

// Names stored in data stay in English; these give the text to show in the current language.
const muscleLabel = (group) => t(`muscle.${group}`);
const exerciseLabel = (name) => (I18n.has(`exercise.${name}`) ? t(`exercise.${name}`) : name);
const repsText = (count) => I18n.plural("reps", count);
const byLabel = (a, b) => exerciseLabel(a).localeCompare(exerciseLabel(b), I18n.locale());

// Finds the stored exercise name for what was typed, in English or in the current language.
function resolveExercise(typed) {
  const known = Logic.findKnownExercise(typed, state.customExercises);
  if (known) return known;
  const lower = Logic.normalizeName(typed).toLowerCase();
  return Object.keys(Logic.DEFAULT_EXERCISES).find((name) => exerciseLabel(name).toLowerCase() === lower) || null;
}

// Turns a validation result (an error key, or "") into text for the current language.
function errorText(key) {
  if (!key) return "";
  const params = { min: Logic.MIN_REST_SECONDS, max: Logic.MAX_REST_SECONDS, unit: state.unit, lengthUnit: Logic.lengthUnitFor(state.unit) };
  return t(key, params);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function option(value, text) {
  return Object.assign(el("option", "", text), { value });
}

let toastTimer;
function showToast(message, { celebrate = false } = {}) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.toggle("record", celebrate);
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), celebrate ? 5000 : 2200);
}

// ---------- Tabs ----------

// The app has two sections, Workout and Diet, each with its own tabs along the bottom.
const TAB_SECTION = { today: "today", log: "workout", routines: "workout", history: "workout", progress: "workout", plan: "diet", weight: "diet", meals: "diet" };
// The tab each section was last on, so switching back lands where you left off.
const lastTabOf = { today: "today", workout: "log", diet: "plan" };

function showTab(name) {
  const section = TAB_SECTION[name];
  lastTabOf[section] = name;
  if (state.section !== section) {
    state.section = section;
    saveState();
  }
  for (const tab of document.querySelectorAll(".tab")) tab.classList.toggle("hidden", tab.id !== `tab-${name}`);
  for (const button of document.querySelectorAll(".tabbar button")) {
    button.classList.toggle("hidden", button.dataset.section !== section);
    button.classList.toggle("active", button.dataset.tab === name);
  }
  for (const button of document.querySelectorAll(".section-switch button")) {
    button.setAttribute("aria-pressed", String(button.dataset.section === section));
  }
  $("stat-strip").classList.toggle("hidden", section !== "workout");
  // Today is a single page, so it has no bottom tabs.
  document.querySelector(".tabbar").classList.toggle("hidden", section === "today");
  if (section === "workout") renderStatStrip();
  if (name === "log") {
    showPanel("log", null);
    renderRoutinePicker();
    renderToday();
  }
  if (name === "routines") {
    showPanel("routines", null);
    renderRoutines();
  }
  if (name === "history") {
    showPanel("history", null);
    renderHistory();
  }
  if (name === "progress") {
    showProgressPanel(null);
    renderProgress();
  }
  if (name === "plan") renderPlan();
  if (name === "weight") renderWeight();
  if (name === "meals") renderMeals();
  if (name === "today") renderTodayScreen();
}

// The row of big numbers above the workout tabs on a computer (hidden on a phone by the stylesheet).
function renderStatStrip() {
  const goal = state.weeklyGoal;
  const week = Logic.weekAtAGlance(state.entries, today(), weekStartDay(), goal);
  // With a goal, the Workouts card counts towards it, and the streak counts the weeks it was reached.
  $("stat-workouts").textContent = goal ? `${week.workouts}/${goal}` : String(week.workouts);
  $("stat-workouts-sub").textContent = goal
    ? t(week.workouts >= goal ? "stats.goalReached" : "stats.toGo", { n: goal - week.workouts })
    : t("stats.lastWeek", { n: week.workoutsLastWeek });
  $("stat-streak-sub").textContent = t(goal ? "stats.streakGoalSub" : "stats.streakSub");
  // The stat strip is for the computer layout; on a phone this line under the heading says how the week is going.
  $("goal-line").classList.toggle("hidden", !goal);
  if (goal) $("goal-line").textContent = t("goal.line", { done: week.workouts, goal }) + (week.workouts >= goal ? " ✓" : "");
  $("stat-sets").textContent = String(week.sets);
  $("stat-sets-sub").textContent = t("stats.lastWeek", { n: week.setsLastWeek });
  $("stat-streak").textContent = String(week.streak);
  const bodyweight = Logic.latestBodyweight(state.bodyweights);
  $("stat-body").textContent = bodyweight === null ? "—" : `${Logic.formatWeight(bodyweight, state.unit)} ${state.unit}`;
  $("stat-body-sub").textContent = t(bodyweight === null ? "stats.none" : "stats.latest");
}

function showSection(section) {
  showTab(lastTabOf[section]);
}

// ---------- Log tab ----------

function renderExerciseOptions() {
  const names = Object.keys({ ...Logic.DEFAULT_EXERCISES, ...state.customExercises }).sort(byLabel);
  $("exercise-options").replaceChildren(...names.map((name) => Object.assign(el("option"), { value: exerciseLabel(name) })));
}

function updateMuscleRow() {
  const name = $("exercise").value;
  const isNew = Logic.normalizeName(name) !== "" && !resolveExercise(name);
  $("muscle-row").classList.toggle("hidden", !isNew);
  renderSuggestion();
}

// The set being edited, if any. Only one set is edited at a time, in whichever list shows it.
let editingEntryId = null;
// The set just added, and its exercise's routine chip, are drawn with a short animation.
let justAddedEntryId = null;
let justLoggedExercise = null;

// Working sets are numbered 1, 2, 3 ...; warm-ups are numbered separately.
function numberSets(sets) {
  let working = 0;
  let warmups = 0;
  return sets.map((entry) => (entry.warmup ? (warmups += 1) : (working += 1)));
}

const setTitle = (entry, number) => t(entry.warmup ? "set.warmupTitle" : "set.title", { n: number });

// The three buttons that rate how a set felt. The chosen one is pressed, and pressing it again clears it.
function feelChips(entry, number) {
  const group = el("div", "feel-chips");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", t("feel.groupAria", { n: number }));
  for (const feel of Logic.FEELS) {
    const chip = el("button", "feel-chip", t(`feel.${feel}`));
    chip.type = "button";
    chip.setAttribute("aria-pressed", String(entry.feel === feel));
    chip.addEventListener("click", () => onFeelPick(entry, feel));
    group.append(chip);
  }
  return group;
}

function onFeelPick(entry, feel) {
  state.entries = Logic.setFeel(state.entries, entry.id, entry.feel === feel ? null : feel);
  saveState();
  renderSetLists();
  renderFocus();
}

function setRow(entry, number) {
  if (entry.id === editingEntryId) return editSetRow(entry, number);
  const item = el("li", entry.id === justAddedEntryId ? "entry just-added" : "entry");
  const text = el("div");
  const weight = `${Logic.formatWeight(entry.weight, state.unit)} ${state.unit}`;
  text.append(el("strong", "", setTitle(entry, number)), el("span", "detail", `${weight} × ${repsText(entry.reps)}`));
  if (!entry.warmup) text.append(feelChips(entry, number));
  const where = { n: number, exercise: exerciseLabel(entry.exercise), date: I18n.formatDate(entry.date) };
  const edit = el("button", "link", t("set.edit"));
  edit.type = "button";
  edit.setAttribute("aria-label", t(entry.warmup ? "set.editWarmupAria" : "set.editAria", where));
  edit.addEventListener("click", () => startEditing(entry));
  const remove = el("button", "link", t("set.delete"));
  remove.type = "button";
  remove.setAttribute("aria-label", t(entry.warmup ? "set.deleteWarmupAria" : "set.deleteAria", where));
  remove.addEventListener("click", () => deleteEntry(entry));
  const actions = el("div", "entry-actions");
  actions.append(edit, remove);
  item.append(text, actions);
  return item;
}

// The same row with the weight and reps turned into fields.
function editSetRow(entry, number) {
  const item = el("li", "entry editing");
  const form = el("form");
  form.noValidate = true;
  const exercise = Object.assign(el("input"), { value: exerciseLabel(entry.exercise), autocomplete: "off" });
  exercise.setAttribute("list", "exercise-options");
  const exerciseLabelNode = el("label", "", t("log.exercise"));
  exerciseLabelNode.append(exercise);
  // As on the Log form, a name we don't know yet needs a muscle group.
  const group = el("select");
  group.replaceChildren(...Logic.MUSCLE_GROUPS.map((g) => option(g, muscleLabel(g))));
  group.value = muscleOf(entry.exercise) || Logic.MUSCLE_GROUPS[0];
  const groupLabel = el("label", "hidden", t("log.newMuscle"));
  groupLabel.append(group);
  const barbell = Object.assign(el("input"), { type: "checkbox" });
  const barbellLabel = el("label", "check hidden");
  barbellLabel.append(barbell, " ", el("span", "", t("barbell.label")));
  exercise.addEventListener("input", () => {
    const isNew = Boolean(Logic.normalizeName(exercise.value) && !resolveExercise(exercise.value));
    groupLabel.classList.toggle("hidden", !isNew);
    barbellLabel.classList.toggle("hidden", !isNew);
  });
  const weight = Object.assign(el("input"), {
    type: "number",
    inputMode: "decimal",
    min: 0,
    step: "any",
    value: Logic.formatWeight(entry.weight, state.unit),
  });
  const reps = Object.assign(el("input"), { type: "number", inputMode: "numeric", min: 1, max: 100, value: entry.reps });
  const weightLabel = el("label", "", t("log.weight", { unit: state.unit }));
  weightLabel.append(weight);
  const repsLabel = el("label", "", t("log.reps"));
  repsLabel.append(reps);
  const fields = el("div", "row");
  fields.append(weightLabel, repsLabel);
  const error = el("p", "error");
  error.setAttribute("role", "alert");
  const save = el("button", "primary", t("set.save"));
  save.type = "submit";
  const cancel = el("button", "secondary", t("set.cancel"));
  cancel.type = "button";
  cancel.addEventListener("click", stopEditing);
  const buttons = el("div", "row");
  buttons.append(save, cancel);
  form.append(el("strong", "", setTitle(entry, number)), exerciseLabelNode, groupLabel, barbellLabel, fields, error, buttons);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const typed = resolveExercise(exercise.value) || Logic.normalizeName(exercise.value);
    saveEdit(entry, { exercise: typed, weight: parseFloat(weight.value), reps: parseInt(reps.value, 10) }, group.value, barbell.checked, error);
  });
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape") stopEditing();
  });
  item.append(form);
  return item;
}

function startEditing(entry) {
  editingEntryId = entry.id;
  renderSetLists();
  const field = document.querySelector(".entry.editing input");
  if (field) field.focus();
}

function stopEditing() {
  editingEntryId = null;
  renderSetLists();
}

function saveEdit(entry, changes, group, barbell, errorNode) {
  const error = Logic.validateEntry(changes);
  errorNode.textContent = errorText(error);
  if (error) return;
  const result = Logic.updateSetDetails(state, entry.id, { ...changes, weight: Logic.toLb(changes.weight, state.unit) }, group, barbell);
  state.entries = result.entries;
  state.customExercises = result.customExercises;
  state.exerciseNotes = result.exerciseNotes;
  state.barbellExercises = result.barbellExercises;
  editingEntryId = null;
  saveState();
  if (result.moved) renderAfterExerciseChange();
  else renderSetLists();
  renderSuggestion();
  showToast(result.moved ? t("toast.setMoved", { exercise: exerciseLabel(result.exercise) }) : t("toast.setUpdated"));
}

function renderSetLists() {
  renderToday();
  renderHistory();
}

// One block per exercise, listing its sets in the order they were logged.
function exerciseGroups(entries) {
  return Logic.groupByExercise(entries).map((group) => {
    const block = el("li", "exercise-group");
    const list = el("ul", "entry-list");
    const numbers = numberSets(group.sets);
    list.append(...group.sets.map((entry, index) => setRow(entry, numbers[index])));
    block.append(el("h4", "", exerciseLabel(group.exercise)), list);
    // Repeat copies the last working set; a warm-up is never repeated.
    const last = Logic.lastSet(Logic.workingSets(group.sets), group.exercise);
    if (last) {
      const shown = { weight: Logic.formatWeight(last.weight, state.unit), unit: state.unit, reps: repsText(last.reps) };
      const repeat = el("button", "secondary repeat-set", t("set.repeat", shown));
      repeat.type = "button";
      repeat.setAttribute("aria-label", t("set.repeatAria", { ...shown, exercise: exerciseLabel(group.exercise) }));
      repeat.addEventListener("click", () => repeatLastSet(group.exercise));
      block.append(repeat);
    }
    return block;
  });
}

function deleteEntry(entry) {
  state.entries = state.entries.filter((e) => e.id !== entry.id);
  saveState();
  showToast(t("toast.deleted"));
  renderSetLists();
}

function renderToday() {
  const date = $("date").value || today();
  const list = $("today-list");
  const entries = state.entries.filter((e) => e.date === date);
  renderStatStrip();
  // A pulsing dot by the heading while today's workout is under way.
  $("today-live").classList.toggle("hidden", date !== today() || Logic.workingSets(entries).length === 0);
  renderRoutineChecklist(Logic.workingSets(entries));
  renderWarmup();
  const note = $("workout-note");
  if (document.activeElement !== note) note.value = state.notes[date] || "";
  $("note-date").textContent = new Intl.DateTimeFormat(I18n.locale(), { dateStyle: "full" }).format(new Date(`${date}T00:00`));
  $("dash-stat-daynote").textContent = state.notes[date] ? Logic.noteExcerpt(state.notes[date]) : t("note.none");
  if (entries.length === 0) {
    const empty = el("li", "empty", t("log.empty"));
    empty.prepend(asciiLifter());
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(...exerciseGroups(entries));
}

function onLogSubmit(event) {
  event.preventDefault();
  const input = {
    exercise: Logic.normalizeName($("exercise").value),
    weight: parseFloat($("weight").value),
    reps: parseInt($("reps").value, 10),
  };
  const date = $("date").value;
  const error = date ? Logic.validateEntry(input) : "error.date";
  $("form-error").textContent = errorText(error);
  if (error) return;
  input.weight = Logic.toLb(input.weight, state.unit);

  const known = resolveExercise(input.exercise);
  if (known) {
    input.exercise = known;
  } else {
    state.customExercises[input.exercise] = $("muscle").value;
    if ($("barbell-check").checked) state.barbellExercises[input.exercise] = true;
  }
  $("barbell-check").checked = false;
  renderExerciseOptions();
  updateMuscleRow();
  addSet(date, input.exercise, input.weight, input.reps);
}

// An id no other set has, even for two sets saved in the same millisecond.
function newEntryId() {
  let id = Date.now();
  while (state.entries.some((entry) => entry.id === String(id))) id += 1;
  return String(id);
}

// Saves one set (the weight in pounds) and everything that follows from it: the lists, the routine
// chip, the rest timer and the message. Used by the Add set form, the Repeat button and focused workouts.
// Returns the new set's id and whether it was a new weight record.
// The routine being worked through: the one in focused mode, or the one chosen on the Log tab, with its exercises
// for the day. Null when there is none.
function routineInPlay(date) {
  if (focus && !focusIsFree()) return { routine: focusRoutine(), slots: focusSlots() };
  const routine = state.routines.find((r) => r.id === $("routine-select").value);
  return routine ? { routine, slots: routineSlotsFor(routine, date) } : null;
}

// What a set of `exercise` means for a superset in the routine in play. Null when it is not in a superset.
// While this exercise is ahead of its partner (and the partner still has sets to do) the next set is the
// partner's, and there is no rest yet. Once the partner has caught up, it is time to rest and go back to the
// first exercise of the pair that is not finished. Returns { partnerNext, goTo, exercise }: where to go next
// (a position in the routine, or null to stay) and the exercise there.
function supersetStep(date, exercise) {
  const inPlay = routineInPlay(date);
  if (!inPlay) return null;
  const here = focus && !focusIsFree() ? focus.index : inPlay.slots.findIndex((slot) => slot.exercise === exercise);
  const partner = here < 0 ? null : Logic.supersetPartner(inPlay.routine.supersets || [], here);
  const partnerSlot = partner === null ? null : inPlay.slots[partner];
  if (!partnerSlot || partnerSlot.exercise === exercise) return null;
  const doneSets = Logic.workingSets(state.entries.filter((e) => e.date === date));
  const count = (name) => doneSets.filter((e) => e.exercise === name).length;
  // An exercise with no target is never finished, so its pair keeps alternating until you move on.
  const finished = (slot) => {
    const target = inPlay.routine.targets && inPlay.routine.targets[slot.original];
    return Boolean(target) && Logic.routineProgress(doneSets, slot.exercise, target).done;
  };
  if (count(exercise) > count(partnerSlot.exercise) && !finished(partnerSlot)) return { partnerNext: true, goTo: partner, exercise: partnerSlot.exercise };
  const next = [Math.min(here, partner), Math.max(here, partner)].find((index) => !finished(inPlay.slots[index]));
  return { partnerNext: false, goTo: next === undefined ? null : next, exercise: next === undefined ? null : inPlay.slots[next].exercise };
}

function addSet(date, exercise, weight, reps) {
  const previousBest = Logic.bestWeight(workingEntries(), exercise);
  const id = newEntryId();
  const daysBefore = state.weeklyGoal ? Logic.weekAtAGlance(state.entries, date, weekStartDay()).workouts : 0;
  // A set in a deload week is marked, so the week after is worked out from the last normal week.
  state.entries.push({ id, date, exercise, weight, reps, ...(inProgramDeload(exercise, date) ? { deload: true } : {}) });
  saveState();
  const advanced = syncProgram(date, exercise);
  const superset = supersetStep(date, exercise);
  // The set that makes the goal's last workout day gets its own message.
  const goalReached = Boolean(state.weeklyGoal) && daysBefore < state.weeklyGoal && Logic.weekAtAGlance(state.entries, date, weekStartDay()).workouts >= state.weeklyGoal;

  justAddedEntryId = id;
  justLoggedExercise = exercise;
  renderToday();
  justAddedEntryId = null;
  justLoggedExercise = null;
  // In a superset the rest waits until the partner has had its set too.
  if (state.rest.autoStart && !(superset && superset.partnerNext)) startRest(state.rest.seconds);
  const setNumber = workingEntries().filter((e) => e.date === date && e.exercise === exercise).length;
  const name = exerciseLabel(exercise);
  const record = Logic.isNewRecord(previousBest, weight);
  if (record) {
    const shown = Logic.formatWeight(weight, state.unit);
    const previous = Logic.formatWeight(previousBest, state.unit);
    showToast(t("toast.record", { exercise: name, weight: shown, previous, unit: state.unit }), { celebrate: true });
  } else if (advanced) {
    showToast(t("program.workoutDone", { next: routineName(advanced.nextRoutineId) }));
  } else if (goalReached) {
    showToast(t("goal.reached", { n: state.weeklyGoal }));
  } else if (superset && superset.partnerNext) {
    showToast(t("superset.next", { exercise: exerciseLabel(superset.exercise) }));
  } else {
    showToast(t("toast.saved", { exercise: name, n: setNumber }));
  }
  // On the Log tab the exercise box follows the superset; focused mode follows it through the return value.
  if (!focus && superset && superset.goTo !== null) pickRoutineExercise(superset.exercise);
  return { id, record, goTo: superset ? superset.goTo : null };
}

// Saves one warm-up set. It is marked so it never counts toward records, volume or plateaus, and it
// does not start the rest timer.
function addWarmupSet(date, exercise, weight, reps) {
  const id = newEntryId();
  state.entries.push({ id, date, exercise, weight, reps, warmup: true });
  saveState();
  justAddedEntryId = id;
  renderToday();
  justAddedEntryId = null;
  showToast(t("toast.warmupSaved", { exercise: exerciseLabel(exercise) }));
}

// Adds another set that copies the exercise's last working set on the day shown.
function repeatLastSet(exercise) {
  const date = $("date").value || today();
  const last = Logic.lastSet(Logic.workingSets(state.entries.filter((e) => e.date === date)), exercise);
  if (last) addSet(date, exercise, last.weight, last.reps);
}

// ---------- Rest timer ----------

let restEndsAt = null;
let restTicker = null;
let audioContext = null;

// The timer counts down to a fixed end time, so it stays correct if the screen locks and wakes.
function startRest(seconds) {
  restEndsAt = Date.now() + seconds * 1000;
  saveFocus();
  prepareAudio();
  $("rest-banner").classList.remove("over");
  $("rest-banner").classList.remove("hidden");
  renderRestLabels();
  clearInterval(restTicker);
  restTicker = setInterval(updateRest, 250);
  updateRest();
}

// Picks a rest timer back up after a reload, counting down to the same end time. A rest that ended
// while the app was closed stays quiet: no late beep.
function resumeRest(endsAt) {
  restEndsAt = endsAt;
  $("rest-banner").classList.remove("over");
  $("rest-banner").classList.remove("hidden");
  renderRestLabels();
  clearInterval(restTicker);
  restTicker = setInterval(updateRest, 250);
  updateRest();
}

// The banner's words depend on whether the rest is still running or has finished.
function renderRestLabels() {
  const over = $("rest-banner").classList.contains("over");
  $("rest-label").textContent = over ? t("rest.over") : t("rest.label");
  $("rest-skip").textContent = over ? t("rest.dismiss") : t("rest.skip");
}

function renderRestAdjustButtons() {
  for (const button of document.querySelectorAll("#rest-adjust button")) {
    const delta = Number(button.dataset.delta);
    button.textContent = delta < 0 ? t("rest.minus", { n: -delta }) : t("rest.plus", { n: delta });
  }
}

function updateRest() {
  if (restEndsAt === null) return;
  const secondsLeft = (restEndsAt - Date.now()) / 1000;
  if (secondsLeft <= 0) {
    finishRest();
    return;
  }
  $("rest-clock").textContent = Logic.formatClock(secondsLeft);
  renderFocusRest();
}

function adjustRest(deltaSeconds) {
  if (restEndsAt === null) return;
  restEndsAt += deltaSeconds * 1000;
  saveFocus();
  updateRest();
}

function finishRest() {
  clearInterval(restTicker);
  restEndsAt = null;
  saveFocus();
  $("rest-banner").classList.add("over");
  renderRestLabels();
  renderFocusRest();
  showToast(t("toast.restOver"));
  if (state.rest.sound) {
    beep();
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }
}

function dismissRest() {
  clearInterval(restTicker);
  restEndsAt = null;
  saveFocus();
  $("rest-banner").classList.add("hidden");
  setRestAdjustOpen(false);
  renderFocusRest();
}

// The ±15s and ±5s buttons stay tucked away until Adjust is tapped.
function setRestAdjustOpen(open) {
  $("rest-adjust").classList.toggle("hidden", !open);
  $("rest-adjust-toggle").setAttribute("aria-expanded", String(open));
}

// Browsers only allow sound after a tap, so the audio context is created when a rest starts.
function prepareAudio() {
  try {
    audioContext = audioContext || new AudioContext();
    if (audioContext.state === "suspended") audioContext.resume();
  } catch (error) {
    audioContext = null;
  }
}

function beep() {
  if (!audioContext) return;
  for (const offset of [0, 0.3]) {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.frequency.value = 880;
    gain.gain.value = 0.2;
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(audioContext.currentTime + offset);
    oscillator.stop(audioContext.currentTime + offset + 0.2);
  }
}

function renderRestSettings() {
  $("rest-seconds").value = state.rest.seconds;
  $("rest-auto").checked = state.rest.autoStart;
  $("rest-sound").checked = state.rest.sound;
}

function onRestSecondsChange() {
  const seconds = parseInt($("rest-seconds").value, 10);
  const error = Logic.validateRestSeconds(seconds);
  $("rest-error").textContent = errorText(error);
  if (error) {
    $("rest-seconds").value = state.rest.seconds;
    return;
  }
  state.rest.seconds = seconds;
  saveState();
  showToast(t("toast.restTime", { time: Logic.formatClock(seconds) }));
}

function onRestToggleChange() {
  state.rest.autoStart = $("rest-auto").checked;
  state.rest.sound = $("rest-sound").checked;
  saveState();
}

// ---------- Exercise demonstrations ----------

// Form tips (when we have them) and a link to a demo video for the chosen exercise.
function renderDemo(exercise) {
  const box = $("demo");
  box.classList.toggle("hidden", !exercise);
  if (!exercise) return;
  const hasTip = I18n.has(`tip.${exercise}`);
  $("demo-tips").classList.toggle("hidden", !hasTip);
  if (hasTip) $("demo-tip").textContent = t(`tip.${exercise}`);
  const link = $("demo-link");
  link.href = Logic.demoUrl(exercise);
  link.setAttribute("aria-label", t("demo.watchLabel", { exercise: exerciseLabel(exercise) }));
}

// ---------- Exercise notes ----------

// The note row under the chosen exercise: "Add a note", or the start of the note that is there.
function renderExerciseNote(exercise) {
  $("exercise-note").classList.toggle("hidden", !exercise);
  if (!exercise) return;
  const note = state.exerciseNotes[exercise] || "";
  const box = $("exercise-note-text");
  if (document.activeElement !== box) box.value = note;
  $("exercise-note-summary").textContent = note ? t("exnote.summary", { note: note.replace(/\s+/g, " ") }) : t("exnote.add");
}

function onExerciseNoteChange() {
  const exercise = resolveExercise($("exercise").value);
  if (!exercise) return;
  state.exerciseNotes = Logic.setExerciseNote(state.exerciseNotes, exercise, $("exercise-note-text").value);
  saveState();
  $("exercise-note-text").value = state.exerciseNotes[exercise] || "";
  renderExerciseNote(exercise);
  showToast(t(state.exerciseNotes[exercise] ? "toast.noteSaved" : "toast.noteRemoved"));
}

// ---------- Plate calculator ----------

const shownNumber = (value) => String(Math.round(value * 100) / 100);

// Shows which plates to load on each side for the weight typed above, in the row under Weight and Reps.
function renderPlates() {
  renderWarmup();
  // Only barbell exercises get it: a known one by its list, a new one by the checkbox.
  const known = resolveExercise($("exercise").value);
  const isNew = !known && Logic.normalizeName($("exercise").value) !== "";
  const show = known ? Logic.usesBarbell(known, state.barbellExercises) : isNew && $("barbell-check").checked;
  $("plates").classList.toggle("hidden", !show);
  const unit = state.unit;
  const bar = state.barWeight[unit];
  const select = $("bar-select");
  select.replaceChildren(...Logic.BARS[unit].map((weight) => option(String(weight), `${weight} ${unit}`)));
  select.value = String(bar);

  const result = Logic.platesPerSide(parseFloat($("weight").value), bar, Logic.PLATES[unit]);
  const summary = $("plates-summary");
  const detail = $("plates-detail");
  if (!result) {
    summary.textContent = t("plates.title");
    detail.textContent = t("plates.empty");
    return;
  }
  if (result.tooLight) {
    summary.textContent = t("plates.tooLight", { bar, unit });
    detail.textContent = summary.textContent;
    return;
  }
  const plates = result.perSide.join(" + ");
  const total = shownNumber(result.loaded);
  if (result.perSide.length === 0) {
    summary.textContent = t("plates.barOnly");
    detail.textContent = `${t("plates.barOnly")} (${bar} ${unit}).`;
  } else {
    summary.textContent = result.short > 0 ? t("plates.summaryClosest", { total, unit, plates }) : t("plates.summary", { plates });
    detail.textContent = t("plates.detail", { bar, unit, plates, total });
  }
  if (result.short > 0) {
    const target = shownNumber(parseFloat($("weight").value));
    detail.textContent += ` ${t("plates.under", { target, unit, short: shownNumber(result.short) })}`;
  }
}

// ---------- Warm-up sets ----------

// The warm-up row under the plate calculator: the ramp up to the weight typed, one Log button per
// set. Only for known barbell exercises (a brand-new exercise needs its first set logged first).
function renderWarmup() {
  const exercise = resolveExercise($("exercise").value);
  const show = Boolean(exercise) && Logic.usesBarbell(exercise, state.barbellExercises);
  $("warmup").classList.toggle("hidden", !show);
  if (!show) return;
  const unit = state.unit;
  const working = parseFloat($("weight").value);
  const sets = Logic.warmupSets(working, state.barWeight[unit], Logic.PLATES[unit]);
  const summary = $("warmup-summary");
  const detail = $("warmup-detail");
  const list = $("warmup-list");
  list.replaceChildren();
  if (!(working > 0)) {
    summary.textContent = t("warmup.title");
    detail.textContent = t("warmup.empty");
    return;
  }
  if (sets.length === 0) {
    summary.textContent = t("warmup.none");
    detail.textContent = t("warmup.noneDetail");
    return;
  }
  summary.textContent = t("warmup.summary", { sets: sets.map((s) => `${shownNumber(s.weight)}×${s.reps}`).join(", ") });
  detail.textContent = t("warmup.detail");
  const date = $("date").value || today();
  const alreadyLogged = (set) =>
    state.entries.some(
      (e) => e.warmup && e.date === date && e.exercise === exercise && e.reps === set.reps && Logic.formatWeight(e.weight, unit) === Logic.formatWeight(Logic.toLb(set.weight, unit), unit)
    );
  list.replaceChildren(
    ...sets.map((set) => {
      const row = el("li", "warmup-row");
      const logged = alreadyLogged(set);
      const label = `${shownNumber(set.weight)} ${unit} × ${repsText(set.reps)}`;
      const button = el("button", "secondary", logged ? t("warmup.logged") : t("warmup.log"));
      button.type = "button";
      button.disabled = logged;
      button.setAttribute("aria-label", t(logged ? "warmup.loggedAria" : "warmup.logAria", { set: label }));
      button.addEventListener("click", () => addWarmupSet(date, exercise, Logic.toLb(set.weight, unit), set.reps));
      row.append(el("span", "", label), button);
      return row;
    })
  );
}

function onBarChange() {
  state.barWeight[state.unit] = Number($("bar-select").value);
  saveState();
  renderPlates();
}

// ---------- Weight suggestions ----------

// A list of sets as short text in the chosen unit, like "145×8, 145×8, 140×8".
function setsText(sets) {
  return sets.map((e) => `${Logic.formatWeight(e.weight, state.unit)}×${e.reps}`).join(", ");
}

// Sets as short text with repeats written once, like "140×8 (×3), 135×6", to fit on one line.
function groupedSetsText(sets) {
  return Logic.groupRepeatedSets(sets)
    .map((set) => {
      const one = `${Logic.formatWeight(set.weight, state.unit)}×${set.reps}`;
      return set.count > 1 ? `${one} (×${set.count})` : one;
    })
    .join(", ");
}

// The target a routine gives an exercise, for the routine currently chosen on the Log tab.
function activeRoutineTarget(exercise) {
  const routine = state.routines.find((r) => r.id === $("routine-select").value);
  if (!routine || !routine.targets) return undefined;
  // A swapped-in exercise inherits the target of the exercise it replaced.
  const slot = routineSlotsFor(routine, $("date").value || today()).find((s) => s.exercise === exercise);
  return slot ? routine.targets[slot.original] : undefined;
}

// What to lift next for an exercise, from the sessions before the given day (so it stays put while you
// log sets): the plain suggestion, and a lighter deload set when its muscle group has stalled. Null for an
// exercise never logged before that day.
function nextSetAdvice(exercise, date) {
  const history = Logic.suggestionHistory(state.entries, date);
  const group = muscleOf(exercise);
  const repGoal = (activeRoutineTarget(exercise) || {}).reps || state.progression.repGoal;
  const jump = Logic.toLb(jumpOf(group), state.unit);
  const suggestion = Logic.suggestNext(history, exercise, repGoal, jump);
  if (!suggestion) return null;
  const status = Logic.plateauStatus(workingEntries(), muscleOf, today(), stallDaysOf).find((s) => s.group === group);
  const stalled = Boolean(status && status.state === "stalled");
  // A program's deload week lightens its exercises whether or not their muscle group has stalled.
  const fromProgram = inProgramDeload(exercise, date);
  const deload = (stalled || fromProgram) && Logic.deloadNext(history, exercise, repGoal, jump);
  return { suggestion, deload, stalled, fromProgram: fromProgram && Boolean(deload), group, repGoal, shown: deload || suggestion };
}

// "Last time (Nov 19): 140×8 (×3) lb." for a suggestion's session.
function lastTimeText(suggestion) {
  return t("suggest.last", { date: I18n.formatShortDate(suggestion.sessionDate), sets: groupedSetsText(suggestion.session), unit: state.unit });
}

// For an exercise with nothing logged yet: the empty bar for a barbell lift, otherwise words about going
// light. A barbell's advice carries its weight (in the unit shown) so Use can fill it in.
function firstTimeAdvice(exercise) {
  const reps = (activeRoutineTarget(exercise) || {}).reps || state.progression.repGoal;
  if (Logic.usesBarbell(exercise, state.barbellExercises)) {
    const weight = state.barWeight[state.unit];
    return { text: t("suggest.firstBar", { weight, unit: state.unit, reps: repsText(reps) }), weight, reps };
  }
  return { text: t("suggest.firstOther", { reps }), weight: null, reps };
}

// The suggestion line itself: the deload set when there is one, otherwise the plain suggestion.
function adviceText(advice) {
  const { shown, deload } = advice;
  const values = { weight: Logic.formatWeight(shown.weight, state.unit), unit: state.unit, reps: repsText(shown.reps) };
  return t(deload ? "suggest.deloadText" : "suggest.text", values);
}

// The weekly goal drop-down in the Workout settings: no goal, or 1 to 7 workouts a week.
function renderWeeklyGoalSetting() {
  const choices = Array.from({ length: Logic.MAX_WEEKLY_GOAL }, (_, i) => option(String(i + 1), String(i + 1)));
  $("weekly-goal").replaceChildren(option("", t("goal.none")), ...choices);
  $("weekly-goal").value = state.weeklyGoal === null ? "" : String(state.weeklyGoal);
}

function onWeeklyGoalChange() {
  const chosen = $("weekly-goal").value;
  state.weeklyGoal = chosen === "" ? null : Number(chosen);
  saveState();
  renderStatStrip();
  showToast(state.weeklyGoal === null ? t("goal.removed") : t("goal.saved", { n: state.weeklyGoal }));
}

function renderSuggestion() {
  const box = $("suggestion");
  const exercise = resolveExercise($("exercise").value);
  renderDemo(exercise);
  renderExerciseNote(exercise);
  renderPlates();
  renderSwap();
  if (!exercise) {
    box.classList.add("hidden");
    return;
  }
  const advice = nextSetAdvice(exercise, $("date").value || today());
  const unit = state.unit;
  box.classList.remove("hidden");
  const useButton = $("use-suggestion");
  if (!advice) {
    const first = firstTimeAdvice(exercise);
    $("suggestion-text").textContent = first.text;
    $("suggestion-detail").textContent = t("suggest.noneDetail");
    $("suggestion-note").textContent = "";
    $("last-time").textContent = "";
    useButton.classList.toggle("hidden", first.weight === null);
    if (first.weight !== null) {
      useButton.dataset.weight = String(first.weight);
      useButton.dataset.reps = first.reps;
    }
    return;
  }
  const { suggestion, deload, stalled, group, repGoal, shown, fromProgram } = advice;
  const weight = Logic.formatWeight(shown.weight, unit);
  const goal = repsText(repGoal);
  // The last session's sets show in plain sight, so you can match or beat them without opening anything.
  $("last-time").textContent = lastTimeText(suggestion);
  $("suggestion-text").textContent = adviceText(advice);
  if (deload) {
    const top = Logic.formatWeight(deload.topWeight, unit);
    const reason = fromProgram
      ? t("program.deloadReason", { n: programStatusNow().deloadEvery, percent: Logic.DELOAD_PERCENT, top, unit })
      : t("suggest.deloadReason", { group: muscleLabel(group), percent: Logic.DELOAD_PERCENT, top, unit });
    $("suggestion-detail").textContent = reason;
    $("suggestion-note").textContent = fromProgram ? t("program.deloadNote", { percent: Logic.DELOAD_PERCENT }) : "";
  } else {
    const reason = suggestion.held
      ? t("suggest.reasonHeld", { goal })
      : suggestion.doubled
        ? t("suggest.reasonDouble", { goal, jump: jumpOf(group) * 2, unit })
        : suggestion.increased
          ? t("suggest.reasonUp", { goal, jump: jumpOf(group), unit })
          : t("suggest.reasonRepeat", { goal, target: repsText(suggestion.reps) });
    $("suggestion-detail").textContent = reason;
    $("suggestion-note").textContent = stalled ? t("suggest.stalled", { group: muscleLabel(group) }) : "";
  }
  useButton.classList.remove("hidden");
  useButton.dataset.weight = weight;
  useButton.dataset.reps = shown.reps;
}

function onUseSuggestion() {
  const button = $("use-suggestion");
  $("weight").value = button.dataset.weight;
  renderPlates();
  $("reps").value = button.dataset.reps;
  $("weight").focus();
}

function renderProgressionSettings() {
  $("rep-goal").value = state.progression.repGoal;
  const rows = Logic.MUSCLE_GROUPS.map((group) => {
    const row = el("div", "setting-row");
    const label = el("label", "", t("progression.jump", { group: muscleLabel(group) }));
    label.htmlFor = `jump-${group}`;
    const input = el("input");
    input.id = `jump-${group}`;
    input.type = "number";
    input.inputMode = "decimal";
    input.min = "0";
    input.step = "any";
    input.value = jumpOf(group);
    input.addEventListener("change", () => onJumpChange(group, input));
    row.append(label, input, el("span", "unit", state.unit));
    return row;
  });
  $("jump-settings").replaceChildren(...rows);
}

function onJumpChange(group, input) {
  const jump = parseFloat(input.value);
  const error = Logic.validateWeightJump(jump);
  $("progression-error").textContent = error ? t("error.withGroup", { group: muscleLabel(group), message: errorText(error) }) : "";
  if (error) {
    input.value = jumpOf(group);
    return;
  }
  state.progression.jumps[state.unit][group] = jump;
  saveState();
  renderSuggestion();
  showToast(t("toast.jumpSet", { group: muscleLabel(group), jump, unit: state.unit }));
}

function onRepGoalChange() {
  const goal = parseInt($("rep-goal").value, 10);
  const error = Logic.validateRepGoal(goal);
  $("progression-error").textContent = errorText(error);
  if (error) {
    $("rep-goal").value = state.progression.repGoal;
    return;
  }
  state.progression.repGoal = goal;
  saveState();
  renderSuggestion();
  showToast(t("toast.repGoal", { goal }));
}

// ---------- Starting a routine (Log tab) ----------

// The drop-down's last choice is a free workout, which has no routine behind it. Its value cannot be
// the id of a routine.
const FREE_WORKOUT = "__free__";

// The drop-down is always shown, since even with no routines it offers the free workout.
function renderRoutinePicker() {
  const select = $("routine-select");
  const previous = select.value;
  const nextInProgram = (programStatusNow() || {}).nextRoutineId;
  const options = [
    option("", t("routine.choose")),
    ...state.routines.map((routine) => option(routine.id, routine.id === nextInProgram ? `${routine.name} (${t("program.nextTag")})` : routine.name)),
    option(FREE_WORKOUT, t("routine.free")),
  ];
  select.replaceChildren(...options);
  if (previous === FREE_WORKOUT || state.routines.some((r) => r.id === previous)) select.value = previous;
  $("routine-hint").classList.toggle("hidden", state.routines.length > 0);
}

function renderRoutineChecklist(todaysEntries) {
  const routine = state.routines.find((r) => r.id === $("routine-select").value);
  const list = $("routine-checklist");
  // The Start button shows once a routine or the free workout is chosen.
  const free = $("routine-select").value === FREE_WORKOUT;
  $("focus-start").classList.toggle("hidden", !routine && !free);
  $("focus-start").textContent = t(routine ? "focus.start" : "focus.startFree");
  if (!routine) {
    list.replaceChildren();
    renderSwap();
    return;
  }
  const current = resolveExercise($("exercise").value);
  // The routine as it is today: swapped exercises stand in for the ones they replaced.
  const slots = routineSlotsFor(routine, $("date").value || today());
  const timesInRoutine = (exercise) => slots.filter((s) => s.exercise === exercise).length;
  list.replaceChildren(
    ...slots.map(({ exercise, original, swapped }, index) => {
      const progress = Logic.routineProgress(todaysEntries, exercise, routine.targets && routine.targets[original]);
      const done = progress.done;
      const total = timesInRoutine(exercise);
      const position = slots.slice(0, index + 1).filter((s) => s.exercise === exercise).length;
      const name =
        total > 1 ? t("routine.repeat", { name: exerciseLabel(exercise), position, total }) : exerciseLabel(exercise);
      const label = progress.goal ? `${name} ${progress.logged}/${progress.goal}` : name;
      const chip = el("button", swapped ? "chip swapped" : "chip", `${swapped ? "⇄ " : ""}${done ? "✓ " : ""}${label}`);
      chip.type = "button";
      chip.classList.toggle("done", done);
      chip.classList.toggle("selected", exercise === current);
      chip.classList.toggle("pulse", exercise === justLoggedExercise);
      chip.setAttribute(
        "aria-label",
        progress.goal ? t("routine.progressAria", { name, count: progress.logged, sets: progress.goal }) : done ? t("routine.loggedAria", { name }) : name
      );
      chip.addEventListener("click", () => pickRoutineExercise(exercise));
      const item = el("li");
      item.append(chip);
      return item;
    })
  );
  renderSwap();
}

// The routine's exercises for one day, with that day's swaps applied.
function routineSlotsFor(routine, date) {
  const overrides = (state.routineSwaps[date] || {})[routine.id];
  return Logic.routineSlots(routine, overrides, allExerciseNames());
}

// The routine slot the exercise on the form fills today, or null when no routine is chosen or the
// exercise is not one of its slots.
function currentSwapSlot() {
  const routine = state.routines.find((r) => r.id === $("routine-select").value);
  const current = resolveExercise($("exercise").value);
  if (!routine || !current) return null;
  const date = $("date").value || today();
  const slot = routineSlotsFor(routine, date).find((s) => s.exercise === current);
  return slot ? { routine, date, slot } : null;
}

// The Swap row under the routine chips: swap the chosen routine exercise for another one, today only.
function renderSwap() {
  const found = currentSwapSlot();
  $("swap").classList.toggle("hidden", !found);
  if (!found) return;
  const { slot } = found;
  $("swap-summary").textContent = t("swap.summary", { name: exerciseLabel(slot.exercise) });
  // Exercises of the same muscle group come first, then the rest.
  const group = muscleOf(slot.exercise);
  const others = allExerciseNames().filter((name) => name !== slot.exercise);
  const optgroup = (label, names) => {
    const node = el("optgroup");
    node.label = label;
    node.append(...names.map((name) => option(name, exerciseLabel(name))));
    return node;
  };
  const sameGroup = others.filter((name) => muscleOf(name) === group);
  const rest = others.filter((name) => muscleOf(name) !== group);
  $("swap-select").replaceChildren(
    option("", t("swap.choose")),
    ...(sameGroup.length ? [optgroup(muscleLabel(group), sameGroup)] : []),
    ...(rest.length ? [optgroup(t("swap.others"), rest)] : [])
  );
  $("swap-undo").classList.toggle("hidden", !slot.swapped);
  $("swap-undo").textContent = t("swap.undo", { name: exerciseLabel(slot.original) });
}

function onSwapChosen() {
  const found = currentSwapSlot();
  const chosen = $("swap-select").value;
  if (!found || !chosen) return;
  const { routine, date, slot } = found;
  state.routineSwaps = Logic.setRoutineSwap(state.routineSwaps, date, routine.id, slot.index, chosen === slot.original ? null : chosen);
  saveState();
  $("swap").open = false;
  showToast(t("toast.swapped", { from: exerciseLabel(slot.exercise), to: exerciseLabel(chosen) }));
  pickRoutineExercise(chosen);
}

function onSwapUndo() {
  const found = currentSwapSlot();
  if (!found || !found.slot.swapped) return;
  const { routine, date, slot } = found;
  state.routineSwaps = Logic.setRoutineSwap(state.routineSwaps, date, routine.id, slot.index, null);
  saveState();
  $("swap").open = false;
  showToast(t("toast.swapUndone", { name: exerciseLabel(slot.original) }));
  pickRoutineExercise(slot.original);
}

// Fills the form with an exercise and, if it has been done before, last time's weight and reps.
function pickRoutineExercise(exercise) {
  $("exercise").value = exerciseLabel(exercise);
  // The last normal set, so the week after a deload starts from the usual weight; sets already logged on
  // the chosen day count, whatever they were.
  const day = $("date").value || today();
  const last = Logic.lastSet(workingEntries().filter((e) => !e.deload || e.date === day), exercise);
  $("weight").value = last ? Logic.formatWeight(last.weight, state.unit) : "";
  renderPlates();
  const target = activeRoutineTarget(exercise);
  $("reps").value = last ? last.reps : target ? target.reps : "";
  updateMuscleRow();
  renderRoutineChecklist(workingEntries().filter((e) => e.date === ($("date").value || today())));
  $("weight").focus();
}

// ---------- Today screen ----------

// One screen for the day across Gym and Diet: the workout due next, the weekly goal, the meals so far and water.
function renderTodayScreen() {
  const date = today();
  $("today-date").textContent = new Intl.DateTimeFormat(I18n.locale(), { dateStyle: "full" }).format(new Date(`${date}T00:00`));
  const line = (text, className = "") => el("p", className, text);
  const button = (text, className, onClick) => {
    const node = el("button", className, text);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  };
  const card = (title, ...children) => {
    const node = el("div", "today-card");
    node.append(el("h3", "", title), ...children);
    return node;
  };
  const actions = (...buttons) => {
    const row = el("div", "today-actions");
    row.append(...buttons);
    return row;
  };

  // Workout: the routine due next (or a free workout), the sets done today, and a start button.
  const status = programStatusNow();
  const sets = Logic.workingSets(state.entries.filter((entry) => entry.date === date));
  const start = status
    ? button(t("today.startRoutine", { name: routineName(status.nextRoutineId) }), "primary", () => startTodayWorkout(status.nextRoutineId))
    : button(t("focus.startFree"), "primary", () => startTodayWorkout(FREE_WORKOUT));
  const workout = card(
    t("section.workout"),
    ...(status ? [line(t("program.logLine", programValues(status)) + (status.deload ? ` ${t("program.deloadNote", { percent: Logic.DELOAD_PERCENT })}` : ""))] : []),
    line(sets.length > 0 ? t("today.logged", { sets: setsCountText(sets.length), exercises: new Set(sets.map((entry) => entry.exercise)).size }) : t("today.nothingLogged")),
    actions(start, button(t("today.openLog"), "secondary", () => showTab("log")))
  );

  // Weekly goal: progress towards it and the streak, or this week's count and a way to set one.
  const goal = state.weeklyGoal;
  const week = Logic.weekAtAGlance(state.entries, date, weekStartDay(), goal);
  const goalCard = card(
    t("goal.heading"),
    ...(goal
      ? [line(t("goal.line", { done: week.workouts, goal }) + (week.workouts >= goal ? " ✓" : "")), line(`${t("stats.streak")}: ${week.streak}`, "hint")]
      : [line(`${t("stats.workouts")}: ${week.workouts}`), line(t("stats.lastWeek", { n: week.workoutsLastWeek }), "hint"), actions(button(t("today.setGoal"), "secondary", openWeeklyGoalSetting))])
  );

  // Meals: today's carbs, calories and protein against the Plan, with a button to add a meal.
  const hasMeals = state.meals.some((meal) => meal.date === date);
  const mealLines = hasMeals ? [t("meals.total", { grams: Logic.dayCarbs(state.meals, date) }), ...dayNutrition(date).lines] : [t("today.noMeals")];
  const meals = card(t("tab.meals"), ...mealLines.map((text) => line(text)), actions(button(t("meals.open"), "secondary", addMealToday)));

  // Water: today's glasses, with a button to take one off or add one.
  const glasses = state.water[date] || 0;
  const minus = button("−", "secondary", () => changeTodayWater(-1));
  minus.disabled = glasses === 0;
  minus.setAttribute("aria-label", t("water.removeAria"));
  const plus = button("+", "secondary", () => changeTodayWater(1));
  plus.setAttribute("aria-label", t("water.addAria"));
  const row = el("div", "today-water");
  row.append(minus, line(state.waterGoal === null ? t("water.count", { count: glasses }) : t("water.countGoal", { count: glasses, goal: state.waterGoal })), plus);
  $("today-cards").replaceChildren(workout, goalCard, meals, card(t("today.water"), row));
}

// Starts a focused workout from Today: on the program's next routine, or a free workout.
function startTodayWorkout(choice) {
  renderRoutinePicker();
  $("routine-select").value = choice;
  $("date").value = today();
  startFocus();
}

function openWeeklyGoalSetting() {
  showTab("log");
  showPanel("log", "workoutsettings");
}

// Opens the meal form on today's meals, whichever day the Meals tab was last showing.
function addMealToday() {
  showTab("meals");
  selectMealDay(today());
  onMealFormOpen();
}

function changeTodayWater(change) {
  changeWaterOn(today(), change);
  renderTodayScreen();
}

// ---------- Program ----------

// The routines in the program being built on the Program panel, in order, until it is saved.
let programDraft = [];

const programStatusNow = () => Logic.programStatus(state.program, state.routines.map((r) => r.id));

// Whether an exercise is lightened right now: it is in one of the program's routines (as swapped that day)
// and the program is in a deload week.
function inProgramDeload(exercise, date) {
  const status = programStatusNow();
  if (!status || !status.deload) return false;
  return status.routineIds.some((id) => routineSlotsFor(state.routines.find((r) => r.id === id), date).some((slot) => slot.exercise === exercise));
}
const routineName = (id) => (state.routines.find((r) => r.id === id) || { name: "" }).name;
// The numbers the program's texts are filled in with.
const programValues = (status) => ({ week: status.week, day: status.day, days: status.daysPerWeek, next: routineName(status.nextRoutineId), done: status.completed });

// The Program card, the line under the routine drop-down, the panel, and the drop-down's "next" tag.
function renderProgram() {
  const status = programStatusNow();
  $("program-line").classList.toggle("hidden", !status);
  $("program-restart").classList.toggle("hidden", !status);
  $("program-stop").classList.toggle("hidden", !state.program);
  $("program-save").textContent = t(state.program ? "program.saveChanges" : "program.start");
  if (status) {
    const values = programValues(status);
    $("program-line").textContent = t("program.logLine", values) + (status.deload ? ` ${t("program.deloadNote", { percent: Logic.DELOAD_PERCENT })}` : "");
    $("program-status").textContent = t("program.status", values) + (status.deload ? ` ${t("program.deloadNote", { percent: Logic.DELOAD_PERCENT })}` : "");
    $("dash-stat-program").textContent = t("program.cardStat", values);
  } else {
    $("program-status").textContent = t("program.none");
    $("dash-stat-program").textContent = t("program.cardNone");
  }
  renderRoutinePicker();
  renderProgramDraft();
  renderProgramDeloadChoice();
  renderStarterPrograms();
}

// The ready-made programs, each with a button that adds its routines and starts it.
function renderStarterPrograms() {
  $("starter-list").replaceChildren(
    ...Object.keys(Logic.STARTER_PROGRAMS).map((key) => {
      const use = el("button", "secondary", t("starter.use"));
      use.type = "button";
      use.addEventListener("click", () => onStarterUse(key));
      const item = el("li");
      item.append(el("strong", "", t(`starter.${key}.name`)), el("p", "hint", t(`starter.${key}.description`)), use);
      return item;
    })
  );
}

// Adds the starter's routines (any it made before are kept as they are) and makes it the program.
function onStarterUse(key) {
  if (state.program && !window.confirm(t("starter.replaceConfirm"))) return;
  const names = Object.fromEntries(Logic.STARTER_PROGRAMS[key].days.map((day) => [day.key, t(`starter.routine.${day.key}`)]));
  const { routines, program } = Logic.starterProgram(key, names);
  const have = new Set(state.routines.map((routine) => routine.id));
  state.routines = [...state.routines, ...routines.filter((routine) => !have.has(routine.id))];
  state.program = program;
  saveState();
  renderRoutines();
  loadProgramDraft();
  showToast(t("starter.added", { name: t(`starter.${key}.name`), first: routines[0].name }));
}

// The "lighter week" drop-down: never, or every 3 to 6 weeks.
function renderProgramDeloadChoice() {
  const select = $("program-deload");
  const chosen = select.value;
  select.replaceChildren(
    ...Logic.PROGRAM_DELOAD_CHOICES.map((n) => option(String(n), n === 0 ? t("program.deloadNever") : t("program.deloadEvery", { n })))
  );
  select.value = chosen || String(state.program ? state.program.deloadEvery : Logic.DEFAULT_PROGRAM_DELOAD);
  $("program-deload-hint").textContent = t("program.deloadHint", { percent: Logic.DELOAD_PERCENT });
}

function renderProgramDraft() {
  const noRoutines = state.routines.length === 0;
  $("program-routine-select").replaceChildren(...state.routines.map((routine) => option(routine.id, routine.name)));
  $("program-routine-select").disabled = noRoutines;
  $("program-add").disabled = noRoutines;
  $("program-no-routines").classList.toggle("hidden", !noRoutines);
  if (programDraft.length === 0) {
    $("program-draft").replaceChildren(el("li", "empty", t("program.draftEmpty")));
    return;
  }
  const button = (text, aria, action, disabled = false) => {
    const node = el("button", "link", text);
    node.type = "button";
    node.setAttribute("aria-label", aria);
    node.disabled = disabled;
    node.addEventListener("click", action);
    return node;
  };
  $("program-draft").replaceChildren(
    ...programDraft.map((id, index) => {
      const name = routineName(id);
      const item = el("li", "entry draft-item");
      item.append(
        el("span", "", `${index + 1}. ${name}`),
        button("↑", t("program.moveUp", { name }), () => moveProgramRoutine(index, -1), index === 0),
        button("↓", t("program.moveDown", { name }), () => moveProgramRoutine(index, 1), index === programDraft.length - 1),
        button(t("routines.remove"), t("program.removeAria", { name }), () => {
          programDraft.splice(index, 1);
          renderProgramDraft();
        })
      );
      return item;
    })
  );
}

function moveProgramRoutine(index, offset) {
  const [id] = programDraft.splice(index, 1);
  programDraft.splice(index + offset, 0, id);
  renderProgramDraft();
}

// Opening the panel starts from the saved program, so changes only count once saved.
function loadProgramDraft() {
  const known = state.routines.map((r) => r.id);
  programDraft = state.program ? state.program.routineIds.filter((id) => known.includes(id)) : [];
  $("program-deload").value = String(state.program ? state.program.deloadEvery : Logic.DEFAULT_PROGRAM_DELOAD);
  // The ready-made programs are open for someone with no program yet, and folded away otherwise.
  $("starter-programs").open = !state.program;
  $("program-error").textContent = "";
  renderProgramDraft();
}

function onProgramAdd() {
  if (!$("program-routine-select").value) return;
  programDraft.push($("program-routine-select").value);
  $("program-error").textContent = "";
  renderProgramDraft();
}

function onProgramSubmit(event) {
  event.preventDefault();
  const error = Logic.validateProgram(programDraft);
  $("program-error").textContent = errorText(error);
  if (error) return;
  // Changing the list keeps the workouts already counted.
  state.program = Logic.sanitizeProgram({ completed: 0, lastDate: "", ...state.program, routineIds: [...programDraft], deloadEvery: Number($("program-deload").value) });
  saveState();
  renderProgram();
  showToast(t("program.saved"));
}

function onProgramRestart() {
  if (!state.program || !window.confirm(t("program.restartConfirm"))) return;
  state.program = { ...state.program, completed: 0, lastDate: "" };
  saveState();
  renderProgram();
  showToast(t("program.restarted"));
}

function onProgramStop() {
  if (!state.program || !window.confirm(t("program.stopConfirm"))) return;
  state.program = null;
  programDraft = [];
  saveState();
  renderProgram();
  showToast(t("program.stopped"));
}

// After a set is logged: when it finishes the routine that is next in the program that day, the workout
// counts and the program moves on. Returns the program's new status, or null when nothing counted.
function syncProgram(date, exercise) {
  const status = programStatusNow();
  if (!status) return null;
  const routine = state.routines.find((r) => r.id === status.nextRoutineId);
  const slots = routineSlotsFor(routine, date);
  if (!slots.some((slot) => slot.exercise === exercise)) return null;
  const doneSets = Logic.workingSets(state.entries.filter((e) => e.date === date));
  const finished = slots.every((slot) => Logic.routineProgress(doneSets, slot.exercise, routine.targets && routine.targets[slot.original]).done);
  if (!finished) return null;
  const updated = Logic.completeProgramWorkout(state.program, date);
  if (updated === state.program) return null;
  state.program = updated;
  saveState();
  renderProgram();
  return programStatusNow();
}

// With a program, the Log tab opens on the routine that is next in it.
function preselectProgramRoutine() {
  const status = programStatusNow();
  if (!status || $("routine-select").value) return;
  $("routine-select").value = status.nextRoutineId;
  renderToday();
  renderSuggestion();
}

// ---------- Focused workout ----------

// While focused mode is open: the routine, which of its exercises is showing, when it started, and the
// sets and records logged since, for the summary at the end. Null when it is closed.
let focus = null;
let wakeLock = null;

const focusDate = () => $("date").value || today();
// What the exercise list is for: "add" a next exercise to a free workout, or "swap" the one showing.
let focusPicking = "add";

// A free workout has no routine (routineId is null) and grows as exercises are picked.
const focusIsFree = () => focus.routineId === null;
const focusRoutine = () => state.routines.find((r) => r.id === focus.routineId);
const focusName = () => (focusIsFree() ? t("focus.freeName") : focusRoutine().name);
const focusSlots = () =>
  focusIsFree() ? focus.exercises.map((exercise) => ({ exercise, original: exercise, swapped: false })) : routineSlotsFor(focusRoutine(), focusDate());
const todaysWorkingSets = () => Logic.workingSets(state.entries.filter((e) => e.date === focusDate()));

// The workout's progress is kept under its own key, apart from the main data, so a phone that reloads
// the app in the background (or a closed tab) picks the workout up again, while backups never carry it.
const FOCUS_KEY = `${STORAGE_KEY}-focus`;
// A workout older than this is not resumed: it was left behind.
const FOCUS_RESUME_HOURS = 12;

// Writes the open workout (and the rest timer's end, if it is running), or clears the record when
// no workout is open.
function saveFocus() {
  try {
    if (focus) localStorage.setItem(FOCUS_KEY, JSON.stringify({ ...focus, date: focusDate(), restEndsAt }));
    else localStorage.removeItem(FOCUS_KEY);
  } catch (error) {
    // Losing the resume record only costs the resume; the sets themselves are saved separately.
  }
}

// Reopens a workout that was open when the app last closed. Nothing is resumed when the routine is
// gone, the record is old, or it cannot be read.
function resumeFocus() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(FOCUS_KEY));
  } catch (error) {
    saved = null;
  }
  const fresh = saved && Date.now() - saved.startedAt < FOCUS_RESUME_HOURS * 3600 * 1000;
  const free = Boolean(fresh) && saved.routineId === null;
  const routine = fresh && !free && state.routines.find((r) => r.id === saved.routineId);
  if (!(routine || free) || !Array.isArray(saved.entryIds) || !/^\d{4}-\d{2}-\d{2}$/.test(saved.date)) {
    localStorage.removeItem(FOCUS_KEY);
    return;
  }
  $("date").value = saved.date;
  focus = {
    routineId: free ? null : routine.id,
    // A free workout's exercises, kept only if they still exist.
    exercises: free && Array.isArray(saved.exercises) ? saved.exercises.filter((name) => typeof name === "string").map(resolveExercise).filter(Boolean) : [],
    index: 0,
    startedAt: saved.startedAt,
    entryIds: saved.entryIds,
    records: Number(saved.records) || 0,
    finishedAt: saved.finishedAt,
  };
  // The Log tab shows the same routine again, which also gives the suggestions its rep targets.
  renderRoutinePicker();
  $("routine-select").value = routine ? routine.id : FREE_WORKOUT;
  // The routine may have lost exercises since; stay inside it.
  const index = Math.min(Math.max(0, Number(saved.index) || 0), Math.max(0, focusSlots().length - 1));
  document.documentElement.classList.add("focus-open");
  $("focus").classList.remove("hidden");
  keepScreenOn(true);
  if (focus.finishedAt) {
    showFocusSummary();
  } else {
    $("focus-exit").classList.remove("hidden");
    $("focus-summary").classList.add("hidden");
    // A free workout that had no exercise yet is still at the list.
    if (free && focus.exercises.length === 0) openFocusPicker();
    else showFocusExercise(index);
  }
  if (saved.restEndsAt > Date.now()) resumeRest(saved.restEndsAt);
  if (focus.exercises.length || routine) renderFocus();
}

// With a routine chosen, starts at its first exercise not done yet today (or the first one when all are
// done). With the free workout chosen, the exercises are picked as you go.
function startFocus() {
  const routine = state.routines.find((r) => r.id === $("routine-select").value);
  if (!routine && $("routine-select").value !== FREE_WORKOUT) return;
  focus = { routineId: routine ? routine.id : null, exercises: [], index: 0, startedAt: Date.now(), entryIds: [], records: 0 };
  document.documentElement.classList.add("focus-open");
  $("focus").classList.remove("hidden");
  $("focus-exit").classList.remove("hidden");
  $("focus-summary").classList.add("hidden");
  keepScreenOn(true);
  if (!routine) {
    openFocusPicker();
    return;
  }
  const done = todaysWorkingSets();
  const firstOpen = focusSlots().findIndex(
    ({ exercise, original }) => !Logic.routineProgress(done, exercise, routine.targets && routine.targets[original]).done
  );
  showFocusExercise(Math.max(0, firstOpen));
}

// The list a free workout picks its next exercise from: the ones done most recently first, then the rest
// by name, narrowed by what is typed in the search box.
function openFocusPicker(mode = "add") {
  focusPicking = mode;
  const slot = mode === "swap" ? focusSlots()[focus.index] : null;
  $("focus-pick-heading").textContent = slot ? t("swap.summary", { name: exerciseLabel(slot.exercise) }) : t("focus.pickHeading");
  $("focus-pick-hint").textContent = t("swap.hint");
  $("focus-pick-hint").classList.toggle("hidden", !slot);
  $("focus-step").classList.add("hidden");
  $("focus-summary").classList.add("hidden");
  $("focus-pick").classList.remove("hidden");
  $("focus-position").textContent = focusName();
  $("focus-search").value = "";
  renderFocusPicker();
  $("focus").scrollTop = 0;
  saveFocus();
}

function renderFocusPicker() {
  const query = $("focus-search").value.trim().toLowerCase();
  const lastDone = new Map();
  for (const entry of state.entries) {
    if (!lastDone.has(entry.exercise) || entry.date > lastDone.get(entry.exercise)) lastDone.set(entry.exercise, entry.date);
  }
  // Swapping: not the exercise showing now; the original gets its own Put back row; the same muscle group
  // comes first, as on the Log tab.
  const slot = focusPicking === "swap" ? focusSlots()[focus.index] : null;
  const group = slot ? muscleOf(slot.exercise) : null;
  const sameGroup = (name) => (slot && muscleOf(name) === group ? 1 : 0);
  const names = allExerciseNames()
    .filter((name) => !slot || (name !== slot.exercise && name !== slot.original))
    .filter((name) => !query || name.toLowerCase().includes(query) || exerciseLabel(name).toLowerCase().includes(query))
    .sort(
      (a, b) =>
        sameGroup(b) - sameGroup(a) ||
        (lastDone.get(b) || "").localeCompare(lastDone.get(a) || "") ||
        exerciseLabel(a).localeCompare(exerciseLabel(b), I18n.locale())
    );
  const row = (name, text) => {
    const button = el("button", "secondary", text);
    button.type = "button";
    button.addEventListener("click", () => onFocusPick(name));
    const item = el("li");
    item.append(button);
    return item;
  };
  const rows = names.map((name) => row(name, `${exerciseLabel(name)} · ${muscleLabel(muscleOf(name))}`));
  if (slot && slot.swapped) rows.unshift(row(slot.original, t("swap.undo", { name: exerciseLabel(slot.original) })));
  $("focus-pick-list").replaceChildren(...(rows.length ? rows : [el("li", "hint", t("focus.pickEmpty"))]));
}

// Swaps the routine exercise showing for another one, for this day only, like the Log tab's Swap. Choosing
// the original puts it back. Sets already logged stay with the exercise they were logged for.
function applyFocusSwap(name) {
  const slot = focusSlots()[focus.index];
  state.routineSwaps = Logic.setRoutineSwap(state.routineSwaps, focusDate(), focus.routineId, slot.index, name === slot.original ? null : name);
  saveState();
  showToast(t("toast.swapped", { from: exerciseLabel(slot.exercise), to: exerciseLabel(name) }));
  showFocusExercise(focus.index);
}

// Picking an exercise already in the workout goes back to it instead of adding it twice.
function onFocusPick(name) {
  if (focusPicking === "swap") {
    applyFocusSwap(name);
    return;
  }
  let index = focus.exercises.indexOf(name);
  if (index === -1) {
    focus.exercises.push(name);
    index = focus.exercises.length - 1;
  }
  showFocusExercise(index);
}

// Cancelling the list goes back to the exercise before it, or leaves when the workout has none yet.
function onFocusPickCancel() {
  if (focusIsFree() && focus.exercises.length === 0) closeFocus();
  else showFocusExercise(focus.index);
}

// Shows one exercise and fills in where to start: the last set done today, else the suggestion.
function showFocusExercise(index) {
  focus.index = index;
  $("focus-pick").classList.add("hidden");
  $("focus-step").classList.remove("hidden");
  const { exercise } = focusSlots()[index];
  const lastToday = Logic.lastSet(todaysWorkingSets(), exercise);
  const advice = nextSetAdvice(exercise, focusDate());
  const start = lastToday || (advice && advice.shown);
  const target = activeRoutineTarget(exercise);
  const first = advice ? null : firstTimeAdvice(exercise);
  $("focus-weight").value = start ? Logic.formatWeight(start.weight, state.unit) : first && first.weight !== null ? String(first.weight) : "";
  $("focus-reps").value = start ? start.reps : (target && target.reps) || state.progression.repGoal;
  $("focus-error").textContent = "";
  renderFocus();
  $("focus").scrollTop = 0;
}

function renderFocus() {
  if (!focus) return;
  const slots = focusSlots();
  const { exercise, original, swapped } = slots[focus.index];
  const routine = focusIsFree() ? null : focusRoutine();
  $("focus-position").textContent = t("focus.position", { routine: focusName(), n: focus.index + 1, total: slots.length });
  $("focus-exercise").textContent = exerciseLabel(exercise);
  $("focus-swapped").textContent = swapped ? t("focus.swappedFor", { name: exerciseLabel(original) }) : "";
  $("focus-swapped").classList.toggle("hidden", !swapped);
  const advice = nextSetAdvice(exercise, focusDate());
  const partnerIndex = routine ? Logic.supersetPartner(routine.supersets || [], focus.index) : null;
  const partnerSlot = partnerIndex === null ? null : slots[partnerIndex];
  $("focus-superset").textContent = partnerSlot ? t("superset.hint", { exercise: exerciseLabel(partnerSlot.exercise) }) : "";
  $("focus-superset").classList.toggle("hidden", !partnerSlot);
  $("focus-deload").textContent = advice && advice.fromProgram ? t("program.deloadNote", { percent: Logic.DELOAD_PERCENT }) : "";
  $("focus-deload").classList.toggle("hidden", !(advice && advice.fromProgram));
  $("focus-suggestion").textContent = advice ? adviceText(advice) : firstTimeAdvice(exercise).text;
  $("focus-last").textContent = advice ? lastTimeText(advice.suggestion) : "";
  $("focus-weight-label").textContent = t("log.weight", { unit: state.unit });

  const sets = todaysWorkingSets().filter((e) => e.exercise === exercise);
  const target = routine && routine.targets && routine.targets[original];
  const values = { sets: groupedSetsText(sets), unit: state.unit, count: sets.length, goal: target ? target.sets : 0 };
  const key = sets.length ? (target ? "focus.setsGoal" : "focus.sets") : target ? "focus.setsNoneGoal" : "focus.setsNone";
  $("focus-sets").textContent = t(key, values);
  // Once a set is logged, the last one can be rated right there.
  const lastLogged = Logic.lastSet(sets, exercise);
  $("focus-feel").classList.toggle("hidden", !lastLogged);
  if (lastLogged) {
    $("focus-feel-label").textContent = t("focus.feelHeading");
    $("focus-feel-chips").replaceChildren(feelChips(lastLogged, sets.length));
  }

  $("focus-prev").disabled = focus.index === 0;
  const last = focus.index === slots.length - 1;
  // A free workout has no end to step towards: after the last exercise, Next adds another one.
  $("focus-next").textContent = t(last ? (focusIsFree() ? "focus.addExercise" : "focus.finish") : "focus.next");
  $("focus-finish").classList.toggle("hidden", !focusIsFree());
  $("focus-swap").classList.toggle("hidden", focusIsFree());
  renderFocusRest();
  saveFocus();
}

// The rest timer, shown large in focused mode while it runs or has just finished.
function renderFocusRest() {
  if (!focus) return;
  const banner = $("rest-banner");
  const showing = !banner.classList.contains("hidden");
  $("focus-rest").classList.toggle("hidden", !showing);
  if (!showing) return;
  const over = banner.classList.contains("over");
  $("focus-rest-label").textContent = over ? t("rest.over") : t("rest.label");
  $("focus-rest-clock").textContent = over ? "" : $("rest-clock").textContent;
  $("focus-rest-skip").textContent = over ? t("rest.dismiss") : t("rest.skip");
}

// The + and − buttons: weight moves by the muscle group's weight jump, reps by one.
function onFocusStep(event) {
  const { step, direction } = event.currentTarget.dataset;
  const sign = Number(direction);
  if (step === "weight") {
    const { exercise } = focusSlots()[focus.index];
    const next = (parseFloat($("focus-weight").value) || 0) + sign * jumpOf(muscleOf(exercise));
    $("focus-weight").value = String(Math.max(0, Math.round(next * 100) / 100));
  } else {
    const next = (parseInt($("focus-reps").value, 10) || 0) + sign;
    $("focus-reps").value = String(Math.min(100, Math.max(1, next)));
  }
}

function onFocusDone() {
  const { exercise } = focusSlots()[focus.index];
  const input = { exercise, weight: parseFloat($("focus-weight").value), reps: parseInt($("focus-reps").value, 10) };
  const error = Logic.validateEntry(input);
  $("focus-error").textContent = errorText(error);
  if (error) return;
  const { id, record, goTo } = addSet(focusDate(), exercise, Logic.toLb(input.weight, state.unit), input.reps);
  focus.entryIds.push(id);
  if (record) focus.records += 1;
  // In a superset the screen moves to the partner, or back to the first of the pair after the rest.
  if (goTo !== null) showFocusExercise(goTo);
  else renderFocus();
}

function onFocusNext() {
  if (focus.index < focusSlots().length - 1) showFocusExercise(focus.index + 1);
  else if (focusIsFree()) openFocusPicker();
  else showFocusSummary();
}

// The end of the workout: how long it took and what was done, from the sets logged in focused mode.
function showFocusSummary() {
  const sets = state.entries.filter((e) => focus.entryIds.includes(e.id));
  focus.finishedAt = focus.finishedAt || Date.now();
  const minutes = Math.max(1, Math.round((focus.finishedAt - focus.startedAt) / 60000));
  const exercises = [...new Set(sets.map((e) => e.exercise))];
  const volume = sets.reduce((sum, e) => sum + e.weight * e.reps, 0);
  const lines = [
    t("focus.summaryTime", { minutes }),
    t("focus.summarySets", { count: sets.length }),
    t("focus.summaryVolume", { volume: Logic.formatWeight(volume, state.unit), unit: state.unit }),
    t("focus.summaryRecords", { count: focus.records }),
    ...exercises.map((name) => `${exerciseLabel(name)}: ${groupedSetsText(sets.filter((e) => e.exercise === name))} ${state.unit}`),
  ];
  $("focus-summary-list").replaceChildren(...lines.map((line) => el("li", "", line)));
  focus.summaryText = [t("focus.shareHeading", { routine: focusName(), date: I18n.formatDate(focusDate()) }), ...lines].join("\n");
  $("focus-step").classList.add("hidden");
  // Back to Log does what Exit would, so only one way out shows.
  $("focus-exit").classList.add("hidden");
  $("focus-summary").classList.remove("hidden");
  $("focus-position").textContent = focusName();
  $("focus").scrollTop = 0;
  saveFocus();
}

function onFocusShare() {
  return shareText(focus.summaryText);
}

// Sends text through the phone's share sheet, or copies it where there is none.
async function shareText(text) {
  try {
    if (navigator.share) {
      await navigator.share({ text });
    } else {
      await navigator.clipboard.writeText(text);
      showToast(t("focus.copied"));
    }
  } catch (error) {
    // Closing the share sheet without choosing anything is not a failure.
    if (error && error.name === "AbortError") return;
    showToast(t("focus.shareFailed"));
  }
}

// Leaving keeps every set: they were saved as they were logged.
function closeFocus() {
  focus = null;
  saveFocus();
  document.documentElement.classList.remove("focus-open");
  $("focus").classList.add("hidden");
  $("focus-pick").classList.add("hidden");
  keepScreenOn(false);
  renderToday();
}

// Asks the phone not to dim the screen during a focused workout, where it supports that.
async function keepScreenOn(on) {
  try {
    if (on && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch (error) {
    wakeLock = null;
  }
}

// ---------- Routines tab ----------

let draftExercises = [];
let draftTargets = {}; // what is typed in each exercise's target boxes: { name: { sets, reps } }
let draftSupersets = []; // the positions of the first exercise of each superset pair in the routine being edited
let editingRoutineId = null;

function allExerciseNames() {
  return Object.keys({ ...Logic.DEFAULT_EXERCISES, ...state.customExercises }).sort(byLabel);
}

function renderRoutines() {
  const list = $("routine-list");
  if (state.routines.length === 0) {
    list.replaceChildren(el("p", "empty", t("routines.empty")));
  } else {
    list.replaceChildren(
      ...state.routines.map((routine) => {
        const card = el("button", "dash-card");
        card.type = "button";
        const icon = el("span", "fold-icon", "🏋️");
        icon.setAttribute("aria-hidden", "true");
        card.append(icon, el("strong", "", routine.name), el("span", "dash-stat", t("routines.count", { count: routine.exercises.length })));
        card.addEventListener("click", () => openRoutine(routine));
        return card;
      })
    );
  }
  $("dash-stat-myex").textContent = t("routines.count", { count: Object.keys(state.customExercises).length });
  $("routine-exercise-select").replaceChildren(...allExerciseNames().map((name) => option(name, exerciseLabel(name))));
  renderRoutineFormText();
  renderRoutineDraft();
  renderMyExercises();
  renderProgram();
}

// The New routine card starts a blank form, unless a routine is half-edited (then Back and return keeps it).
function onRoutinesCard(panel) {
  if (panel === "routine-form" && editingRoutineId) resetRoutineForm();
  if (panel === "program") loadProgramDraft();
  showPanel("routines", panel);
}

// One routine's panel: its exercises with targets, and what you can do with it.
function openRoutine(routine) {
  $("routine-view-title").textContent = routine.name;
  const targetOf = (exercise) => (routine.targets && routine.targets[exercise] ? ` ${routine.targets[exercise].sets}×${routine.targets[exercise].reps}` : "");
  $("routine-view-exercises").replaceChildren(
    ...routine.exercises.map((exercise, index) => {
      const paired = Logic.supersetPartner(routine.supersets || [], index) !== null;
      return el("li", "entry", `${index + 1}. ${exerciseLabel(exercise)}${targetOf(exercise)}${paired ? ` · ${t("superset.tag")}` : ""}`);
    })
  );
  $("routine-view-start").onclick = () => {
    showTab("log");
    $("routine-select").value = routine.id;
    $("routine-select").dispatchEvent(new Event("change", { bubbles: true }));
  };
  $("routine-view-edit").onclick = () => {
    startEditingRoutine(routine);
    showPanel("routines", "routine-form");
  };
  $("routine-view-delete").onclick = () => deleteRoutine(routine);
  showPanel("routines", "routine-view");
}

// ---------- My exercises (edit or delete the ones added on the Log tab) ----------

let editingExerciseName = null;

function renderMyExercises() {
  const names = Object.keys(state.customExercises).sort(byLabel);
  $("my-exercises").replaceChildren(
    ...(names.length === 0
      ? [el("p", "empty", t("myex.empty"))]
      : names.map((name) => (name === editingExerciseName ? editExerciseCard(name) : exerciseCard(name))))
  );
}

function exerciseCard(name) {
  const card = el("div", "routine-card");
  const header = el("div", "entry-header");
  header.append(el("strong", "", name));
  const edit = el("button", "link", t("routines.edit"));
  edit.type = "button";
  edit.setAttribute("aria-label", t("myex.editAria", { name }));
  edit.addEventListener("click", () => startEditingExercise(name));
  const remove = el("button", "link", t("routines.delete"));
  remove.type = "button";
  remove.setAttribute("aria-label", t("myex.deleteAria", { name }));
  remove.addEventListener("click", () => deleteCustomExercise(name));
  const actions = el("div", "routine-actions");
  actions.append(edit, remove);
  header.append(actions);
  const details = [muscleLabel(state.customExercises[name]), Logic.usesBarbell(name, state.barbellExercises) ? t("barbell.badge") : null];
  card.append(header, el("p", "", details.filter(Boolean).join(" · ")));
  return card;
}

function editExerciseCard(name) {
  const card = el("form", "routine-card");
  card.noValidate = true;
  const nameInput = Object.assign(el("input"), { value: name, autocomplete: "off" });
  const nameLabel = el("label", "", t("routines.name"));
  nameLabel.append(nameInput);
  const group = el("select");
  group.replaceChildren(...Logic.MUSCLE_GROUPS.map((g) => option(g, muscleLabel(g))));
  group.value = state.customExercises[name];
  const groupLabel = el("label", "", t("myex.muscle"));
  groupLabel.append(group);
  const barbell = Object.assign(el("input"), { type: "checkbox", checked: Logic.usesBarbell(name, state.barbellExercises) });
  const barbellLabel = el("label", "check");
  barbellLabel.append(barbell, " ", el("span", "", t("barbell.label")));
  const error = el("p", "error");
  error.setAttribute("role", "alert");
  const save = el("button", "primary", t("set.save"));
  save.type = "submit";
  const cancel = el("button", "secondary", t("set.cancel"));
  cancel.type = "button";
  cancel.addEventListener("click", stopEditingExercise);
  card.append(nameLabel, groupLabel, barbellLabel, error, save, cancel);
  card.addEventListener("submit", (event) => {
    event.preventDefault();
    saveExerciseEdit(name, nameInput.value, group.value, barbell.checked, error);
  });
  card.addEventListener("keydown", (event) => {
    if (event.key === "Escape") stopEditingExercise();
  });
  return card;
}

function startEditingExercise(name) {
  editingExerciseName = name;
  renderMyExercises();
  document.querySelector("#my-exercises input").focus();
}

function stopEditingExercise() {
  editingExerciseName = null;
  renderMyExercises();
}

function saveExerciseEdit(name, newName, group, barbell, errorNode) {
  const error = Logic.normalizeName(newName) ? "" : "error.exerciseName";
  errorNode.textContent = errorText(error);
  if (error) return;
  const result = Logic.renameExercise(state, name, newName, group, barbell);
  if (result.merging && !window.confirm(t("myex.mergeConfirm", { from: name, to: result.newName, sets: Logic.exerciseUsage(state, name).sets }))) return;
  state.entries = result.entries;
  state.routines = result.routines;
  state.customExercises = result.customExercises;
  state.exerciseNotes = result.exerciseNotes;
  state.barbellExercises = result.barbellExercises;
  // A routine being edited right now keeps its place, with the new name and no duplicate.
  const renamedDraft = draftExercises.map((exercise) => (exercise === name ? result.newName : exercise));
  setDraftExercises(
    renamedDraft.filter((exercise, index, all) => all.indexOf(exercise) === index),
    renamedDraft.map((exercise, index, all) => all.indexOf(exercise) === index)
  );
  if (draftTargets[name]) {
    draftTargets[result.newName] = draftTargets[result.newName] || draftTargets[name];
    delete draftTargets[name];
  }
  editingExerciseName = null;
  saveState();
  renderAfterExerciseChange();
  showToast(t("toast.exerciseSaved"));
}

function deleteCustomExercise(name) {
  const usage = Logic.exerciseUsage(state, name);
  if (!window.confirm(t("myex.deleteConfirm", { name, sets: usage.sets, routines: usage.routines }))) return;
  const result = Logic.deleteExercise(state, name);
  state.entries = result.entries;
  state.routines = result.routines;
  state.customExercises = result.customExercises;
  state.exerciseNotes = result.exerciseNotes;
  state.barbellExercises = result.barbellExercises;
  setDraftExercises(
    draftExercises.filter((exercise) => exercise !== name),
    draftExercises.map((exercise) => exercise !== name)
  );
  delete draftTargets[name];
  saveState();
  renderAfterExerciseChange();
  showToast(t("toast.routineDeleted", { name }));
}

// Exercise names appear in almost every list, so refresh them all after a rename or delete.
function renderAfterExerciseChange() {
  renderExerciseOptions();
  renderRoutines();
  renderRoutinePicker();
  renderToday();
  renderHistory();
  renderProgress();
  renderSuggestion();
}

// The form's title and save button change while an existing routine is being edited.
function renderRoutineFormText() {
  const editing = state.routines.find((r) => r.id === editingRoutineId);
  $("routine-form-title").textContent = editing ? t("routines.editingTitle", { name: editing.name }) : t("routines.newTitle");
  $("routine-save").textContent = editing ? t("routines.update") : t("routines.save");
}

// Changes the exercises being edited and keeps the superset pairs that still make sense: `keep` says, for each
// exercise in the old list, whether it stays.
function setDraftExercises(next, keep) {
  draftSupersets = Logic.keepSupersets(draftSupersets, keep);
  draftExercises = next;
}

// The tick box that pairs an exercise with the one below it. A pair cannot overlap another, so the boxes
// next to a pair are off.
function supersetCheck(index, exercise) {
  const marked = draftSupersets.includes(index);
  const box = Object.assign(el("input"), { type: "checkbox", checked: marked });
  box.disabled = !marked && (draftSupersets.includes(index - 1) || draftSupersets.includes(index + 1));
  box.setAttribute("aria-label", t("superset.withNextAria", { exercise: exerciseLabel(exercise) }));
  box.addEventListener("change", () => {
    draftSupersets = box.checked ? [...draftSupersets, index].sort((a, b) => a - b) : draftSupersets.filter((first) => first !== index);
    renderRoutineDraft();
  });
  const label = el("label", "superset-check");
  label.append(box, el("span", "", t("superset.withNext")));
  return label;
}

function renderRoutineDraft() {
  const draft = $("routine-draft");
  if (draftExercises.length === 0) {
    draft.replaceChildren(el("li", "empty", t("routines.draftEmpty")));
    return;
  }
  draft.replaceChildren(
    ...draftExercises.map((exercise, index) => {
      const item = el("li", "entry draft-item");
      item.append(el("span", "", `${index + 1}. ${exerciseLabel(exercise)}`));
      const remove = el("button", "link", t("routines.remove"));
      remove.type = "button";
      remove.setAttribute("aria-label", t("routines.removeAria", { exercise: exerciseLabel(exercise) }));
      remove.addEventListener("click", () => {
        setDraftExercises(
          draftExercises.filter((_, i) => i !== index),
          draftExercises.map((_, i) => i !== index)
        );
        if (!draftExercises.includes(exercise)) delete draftTargets[exercise];
        renderRoutineDraft();
      });
      item.append(remove, targetFields(exercise));
      if (index < draftExercises.length - 1) item.append(supersetCheck(index, exercise));
      return item;
    })
  );
}

// The optional "sets" and "reps" target boxes under an exercise in the routine being edited.
function targetFields(exercise) {
  const row = el("div", "target-row");
  const field = (key, labelText, ariaKey) => {
    const input = Object.assign(el("input"), {
      type: "number",
      inputMode: "numeric",
      min: 1,
      step: 1,
      value: (draftTargets[exercise] || {})[key] || "",
    });
    input.setAttribute("aria-label", t(ariaKey, { exercise: exerciseLabel(exercise) }));
    input.addEventListener("input", () => {
      draftTargets[exercise] = { sets: "", reps: "", ...draftTargets[exercise], [key]: input.value };
    });
    const label = el("label", "", labelText);
    label.append(input);
    return label;
  };
  row.append(field("sets", t("routines.targetSets"), "routines.setsAria"), field("reps", t("log.reps"), "routines.repsAria"));
  return row;
}

function addDraftExercise() {
  const exercise = $("routine-exercise-select").value;
  if (!exercise) return;
  $("routine-error").textContent = "";
  draftExercises.push(exercise);
  renderRoutineDraft();
}

function resetRoutineForm() {
  editingRoutineId = null;
  draftExercises = [];
  draftSupersets = [];
  draftTargets = {};
  $("routine-name").value = "";
  $("routine-error").textContent = "";
  $("routine-cancel").classList.add("hidden");
  renderRoutineFormText();
  renderRoutineDraft();
}

function startEditingRoutine(routine) {
  editingRoutineId = routine.id;
  draftExercises = [...routine.exercises];
  draftSupersets = Logic.sanitizeSupersets(routine.supersets, routine.exercises.length);
  draftTargets = Object.fromEntries(
    Object.entries(routine.targets || {}).map(([name, target]) => [name, { sets: String(target.sets), reps: String(target.reps) }])
  );
  $("routine-name").value = routine.name;
  $("routine-error").textContent = "";
  $("routine-cancel").classList.remove("hidden");
  renderRoutineFormText();
  renderRoutineDraft();
  $("routine-name").focus();
}

function deleteRoutine(routine) {
  state.routines = state.routines.filter((r) => r.id !== routine.id);
  state.program = Logic.removeRoutineFromProgram(state.program, routine.id);
  if (editingRoutineId === routine.id) resetRoutineForm();
  saveState();
  renderProgram();
  closePanel("routines");
  showToast(t("toast.routineDeleted", { name: routine.name }));
}

function onRoutineSubmit(event) {
  event.preventDefault();
  const routine = { name: Logic.normalizeName($("routine-name").value), exercises: [...draftExercises] };
  const parsed = Logic.parseTargets(routine.exercises, draftTargets);
  const error = Logic.validateRoutine(routine) || parsed.error || "";
  routine.targets = parsed.targets;
  $("routine-error").textContent = errorText(error);
  if (error) return;
  // A routine keeps a supersets list only when it has any.
  const supersets = Logic.sanitizeSupersets(draftSupersets, routine.exercises.length);
  const withSupersets = (saved) => {
    const next = { ...saved };
    if (supersets.length > 0) next.supersets = supersets;
    else delete next.supersets;
    return next;
  };
  if (editingRoutineId) {
    state.routines = state.routines.map((r) => (r.id === editingRoutineId ? withSupersets({ ...r, ...routine }) : r));
  } else {
    state.routines.push(withSupersets({ id: String(Date.now()), ...routine }));
  }
  saveState();
  showToast(t("toast.routineSaved", { name: routine.name }));
  resetRoutineForm();
  closePanel("routines");
}

// ---------- History tab ----------

// ---------- Calendar ----------

let calendarMonth = null; // { year, month } being shown; starts on the current month

// 0 = Sunday ... 6 = Saturday, from the language's locale when the browser can tell us.
function weekStartDay() {
  const locale = new Intl.Locale(I18n.locale());
  const info = locale.getWeekInfo ? locale.getWeekInfo() : locale.weekInfo;
  return info ? info.firstDay % 7 : 0;
}

function showCalendarMonth(change) {
  const { year, month } = calendarMonth;
  const shifted = new Date(year, month + change, 1);
  calendarMonth = { year: shifted.getFullYear(), month: shifted.getMonth() };
  renderCalendar();
}

function renderCalendar() {
  if (!calendarMonth) {
    const now = new Date();
    calendarMonth = { year: now.getFullYear(), month: now.getMonth() };
  }
  const { year, month } = calendarMonth;
  const locale = I18n.locale();
  const weekStart = weekStartDay();
  const workoutDates = new Set(state.entries.map((e) => e.date));
  const todayDate = today();

  $("calendar-title").textContent = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(new Date(year, month, 1));
  // 4 January 2026 is a Sunday, so it gives the weekday names in order.
  const weekdays = Array.from({ length: 7 }, (_, i) => {
    const name = new Intl.DateTimeFormat(locale, { weekday: "narrow" }).format(new Date(2026, 0, 4 + ((weekStart + i) % 7)));
    return el("span", "weekday", name);
  });
  const days = Logic.monthCells(year, month, weekStart).map((date) => {
    if (!date) return el("span");
    const dayNumber = Number(date.slice(8));
    const hasWorkout = workoutDates.has(date);
    const cell = el(hasWorkout ? "button" : "span", "day-cell", String(dayNumber));
    if (date === todayDate) cell.classList.add("today");
    if (state.notes[date]) cell.classList.add("has-note");
    if (hasWorkout) {
      cell.type = "button";
      cell.setAttribute("aria-label", t("calendar.dayAria", { date: I18n.formatDate(date) }));
      cell.addEventListener("click", () => showHistoryDay(date));
    }
    return cell;
  });
  $("calendar-grid").replaceChildren(...weekdays, ...days);

  const prefix = `${year}-${String(month + 1).padStart(2, "0")}-`;
  const thisMonth = [...workoutDates].filter((date) => date.startsWith(prefix)).length;
  $("calendar-stats").textContent = t("calendar.stats", {
    count: thisMonth,
    streak: I18n.weeksText(Logic.currentWeeklyStreak(workoutDates, todayDate, weekStart)),
  });
}

// Scrolls the history list to a day and briefly highlights it.
function showHistoryDay(date) {
  const day = document.getElementById(`day-${date}`);
  if (!day) return;
  const fold = day.closest("details.older-days");
  if (fold) fold.open = true;
  day.scrollIntoView({ block: "start" });
  day.classList.remove("flash");
  void day.offsetWidth; // restarts the highlight if the same day is tapped twice
  day.classList.add("flash");
}

// Saves the note for the day shown in the date field.
function onNoteChange() {
  const date = $("date").value || today();
  state.notes = Logic.setNote(state.notes, date, $("workout-note").value);
  $("workout-note").value = state.notes[date] || "";
  saveState();
  renderHistory();
  showToast(t(state.notes[date] ? "toast.noteSaved" : "toast.noteRemoved"));
}

const RECENT_DAYS = 7; // days shown before "Show older days"
const openHistoryLines = new Set(); // "date|exercise" lines the user has opened, kept across redraws
let olderDaysOpen = false;

// One day: its date, its note, and a line for each exercise that opens to show its sets.
function historyDay(date) {
  const day = el("section", "day");
  day.id = `day-${date}`;
  day.append(el("h3", "", I18n.formatDate(date)));
  if (state.notes[date]) day.append(el("p", "day-note", state.notes[date]));
  for (const group of Logic.groupByExercise(state.entries.filter((e) => e.date === date))) {
    const key = `${date}|${group.exercise}`;
    const line = el("details", "exercise-line");
    // A set being edited keeps its exercise open, so the edit form is never hidden.
    line.open = openHistoryLines.has(key) || group.sets.some((entry) => entry.id === editingEntryId);
    line.addEventListener("toggle", () => (line.open ? openHistoryLines.add(key) : openHistoryLines.delete(key)));
    const summary = el("summary");
    // The one-line summary lists the working sets; the warm-ups are inside the opened card.
    const working = Logic.workingSets(group.sets);
    summary.append(el("span", "exercise-name", exerciseLabel(group.exercise)), el("span", "exercise-sets", setsText(working.length ? working : group.sets)));
    const sets = el("ul", "entry-list");
    const numbers = numberSets(group.sets);
    sets.append(...group.sets.map((entry, index) => setRow(entry, numbers[index])));
    line.append(summary, sets);
    day.append(line);
  }
  return day;
}

// True until something has been logged or noted, so History can say there is nothing yet.
const isAppEmpty = () => state.entries.length === 0 && Object.keys(state.notes).length === 0;

function renderHistory() {
  renderCalendar();
  const container = $("history");
  if (isAppEmpty()) {
    container.replaceChildren(el("p", "empty", t("history.empty")));
    return;
  }
  const dates = [...new Set([...state.entries.map((e) => e.date), ...Object.keys(state.notes)])].sort().reverse();
  const recent = dates.slice(0, RECENT_DAYS).map(historyDay);
  const older = dates.slice(RECENT_DAYS);
  if (older.length > 0) {
    const fold = el("details", "older-days");
    fold.open = olderDaysOpen;
    fold.addEventListener("toggle", () => (olderDaysOpen = fold.open));
    fold.append(el("summary", "", t("history.older", { count: older.length })), ...older.map(historyDay));
    recent.push(fold);
  }
  container.replaceChildren(...recent);
}

// The sample data is offered in the settings gear at all times; it is added next to the real data
// (once only) and can be removed again without touching anything the user logged.
function onLoadSample() {
  Object.assign(state, Logic.withSampleData(state, Logic.sampleData(today())));
  afterSampleChange();
  showToast(t("toast.sample"));
}

function onRemoveSample() {
  if (!window.confirm(t("sample.removeConfirm"))) return;
  Object.assign(state, Logic.withoutSampleData(state));
  afterSampleChange();
  showToast(t("toast.sampleRemoved"));
}

function afterSampleChange() {
  saveState();
  $("sample-remove").classList.toggle("hidden", !Logic.hasSampleData(state));
  renderRoutinePicker();
  renderSetLists();
  renderRoutines();
  renderMeals();
  renderPlan();
  renderWeight();
}

// ---------- Backup and restore ----------

// The backup of everything as text, with the file name it is saved under.
function backupContents() {
  const backup = Logic.makeBackup(state, new Date().toISOString());
  return { text: JSON.stringify(backup, null, 2), name: `one-workout-a-day-${today()}.json` };
}

function downloadBackup() {
  const { text, name } = backupContents();
  const link = Object.assign(el("a"), { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: name });
  link.click();
  URL.revokeObjectURL(link.href);
}

function onBackupDownload() {
  downloadBackup();
  showToast(t("toast.backupSaved"));
}

// Hands the backup to the phone's share sheet (AirDrop, Messages, Files), or downloads it where there is none.
// The other phone restores or merges it with the backup file chooser, as with any backup.
async function onBackupSend() {
  const { text, name } = backupContents();
  const file = new File([text], name, { type: "application/json" });
  if (!(navigator.canShare && navigator.canShare({ files: [file] }))) {
    downloadBackup();
    showToast(t("backup.sendFallback"));
    return;
  }
  try {
    await navigator.share({ files: [file], title: t("app.title") });
    showToast(t("backup.sent"));
  } catch (error) {
    // Closing the share sheet without choosing anything is not a failure.
    if (error && error.name === "AbortError") return;
    showToast(t("focus.shareFailed"));
  }
}

async function onBackupFileChosen(event) {
  const input = event.target;
  const file = input.files[0];
  input.value = ""; // lets the same file be chosen again
  if (!file) return;
  const result = Logic.parseBackup(await file.text());
  const restored = result.data && normalizeState(result.data);
  if (!restored) {
    $("backup-error").textContent = errorText(result.error || "error.backupFile");
    return;
  }
  $("backup-error").textContent = "";
  const date = result.exportedAt ? I18n.formatDate(Logic.toDateString(new Date(result.exportedAt))) : "?";
  pendingBackup = { restored, date, merge: Logic.mergeBackup(state, restored) };
  renderBackupChoice();
}

// The backup that was just chosen, waiting for Merge, Replace everything or Cancel.
let pendingBackup = null;

const BACKUP_COUNT_ORDER = ["sets", "bodyweights", "measurements", "routines", "meals", "notes", "exercises"];

// Shows what the chosen backup would add to this browser, with the three choices.
function renderBackupChoice() {
  const panel = $("backup-merge");
  panel.classList.toggle("hidden", !pendingBackup);
  if (!pendingBackup) return;
  const { date, merge } = pendingBackup;
  const total = BACKUP_COUNT_ORDER.reduce((sum, key) => sum + merge.counts[key], 0);
  $("backup-merge-summary").textContent = t(total === 0 ? "backup.mergeNothing" : "backup.mergeSummary", { date });
  $("backup-merge-counts").replaceChildren(
    ...(total === 0 ? [] : BACKUP_COUNT_ORDER.map((key) => el("li", "", `${t(`backup.new.${key}`)}: ${merge.counts[key]}`)))
  );
  $("backup-merge-go").disabled = total === 0;
}

function closeBackupChoice() {
  pendingBackup = null;
  renderBackupChoice();
}

function onBackupMerge() {
  if (!pendingBackup) return;
  state = pendingBackup.merge.data;
  saveState();
  closeBackupChoice();
  applyLanguage();
  showToast(t("toast.backupMerged"));
}

function onBackupReplace() {
  if (!pendingBackup) return;
  const { restored, date } = pendingBackup;
  if (!window.confirm(t("backup.confirm", { date, count: restored.entries.length }))) return;
  state = restored;
  I18n.setLanguage(state.language);
  saveState();
  closeBackupChoice();
  applyAppearance();
  renderRestSettings();
  applyLanguage();
  showToast(t("toast.backupRestored"));
}

// ---------- Progress tab ----------

function plateauText(status) {
  if (status.state === "stalled") {
    return t("plateau.stalled", { since: I18n.daysText(status.sinceRecord), limit: I18n.daysText(status.stallDays) });
  }
  if (status.state === "progressing") {
    return t("plateau.progressing", { when: I18n.daysAgoText(status.sinceRecord), limit: I18n.daysText(status.stallDays) });
  }
  return t("plateau.new", { sessions: status.sessions, needed: Logic.MIN_SESSIONS_TO_JUDGE });
}

function renderPlateaus() {
  const container = $("plateau-cards");
  const statuses = Logic.plateauStatus(workingEntries(), muscleOf, today(), stallDaysOf);
  if (statuses.length === 0) {
    container.replaceChildren(el("p", "empty", t("progress.plateauEmpty")));
    return;
  }
  container.replaceChildren(
    ...statuses.map((s) => {
      const card = el("div", `card ${s.state}`);
      card.append(el("strong", "", muscleLabel(s.group)), el("span", "badge", t(`badge.${s.state}`)));
      card.append(el("p", "", plateauText(s)));
      if (s.state === "stalled") card.append(el("p", "deload-tip", t("plateau.deloadTip", { percent: Logic.DELOAD_PERCENT })));
      return card;
    })
  );
}

// ---------- Plateau history ----------

// Each muscle group that has had a plateau, with a summary line and its plateaus, newest first.
function renderPlateauHistory() {
  const history = Logic.plateauHistory(workingEntries(), muscleOf, today(), stallDaysOf);
  $("plateau-history-hint").textContent = t("plateauHistory.hint", { sessions: Logic.MIN_SESSIONS_TO_JUDGE });
  if (history.length === 0) {
    $("plateau-history").replaceChildren(el("p", "empty", t("plateauHistory.empty")));
    return;
  }
  $("plateau-history").replaceChildren(
    ...history.map(({ group, plateaus }) => {
      const section = el("div", "plateau-group");
      const longest = Math.max(...plateaus.map((p) => p.days));
      section.append(el("strong", "", muscleLabel(group)), el("p", "hint", t("plateauHistory.summary", { count: plateaus.length, longest: I18n.daysText(longest) })));
      for (const p of plateaus) {
        const item = el("div", p.end === null ? "plateau-item ongoing" : "plateau-item");
        const days = I18n.daysText(p.days);
        if (p.end === null) {
          const head = el("p", "", t("plateauHistory.ongoing", { days, start: I18n.formatDate(p.start) }));
          item.append(head, el("span", "badge", t("plateauHistory.now")));
        } else {
          item.append(el("p", "", t("plateauHistory.range", { days, start: I18n.formatDate(p.start), end: I18n.formatDate(p.end) })));
          const key = p.brokenBy.first ? "plateauHistory.brokenByNew" : "plateauHistory.brokenBy";
          item.append(el("p", "detail", t(key, { exercise: exerciseLabel(p.brokenBy.exercise), weight: Logic.formatWeight(p.brokenBy.weight, state.unit), unit: state.unit })));
        }
        section.append(item);
      }
      return section;
    })
  );
}

// ---------- Weekly volume ----------

const setsCountText = (count) => I18n.plural("volumeSets", count);

function renderVolume() {
  const { low, high } = Logic.VOLUME_RANGE;
  $("volume-hint").textContent = t("volume.hint", { weeks: Logic.VOLUME_WEEKS, low, high });
  const { groups } = Logic.weeklyVolume(workingEntries(), muscleOf, today(), weekStartDay());
  if (groups.length === 0) {
    $("volume-groups").replaceChildren(el("p", "empty", t("volume.empty")));
    return;
  }
  // Groups that were under the band last week are marked, and said so once above the rows.
  const lowGroups = new Map(Logic.lowVolumeGroups(groups).map(({ group, sets }) => [group, sets]));
  $("volume-low-hint").textContent = t("volume.lowHint", { low });
  $("volume-low-hint").classList.toggle("hidden", lowGroups.size === 0);
  // One scale for every group, so the bars can be compared between groups.
  const scale = Math.max(high, ...groups.flatMap((g) => g.counts));
  $("volume-groups").replaceChildren(
    ...groups.map(({ group, counts }) => {
      const bars = el("div", "volume-bars");
      bars.setAttribute("role", "img");
      bars.setAttribute("aria-label", t("volume.aria", { group: muscleLabel(group), counts: counts.join(", ") }));
      const band = el("div", "volume-band");
      band.style.bottom = `${(low / scale) * 100}%`;
      band.style.height = `${((high - low) / scale) * 100}%`;
      bars.append(band);
      counts.forEach((count, i) => {
        const bar = el("span", i === counts.length - 1 ? "volume-bar current" : "volume-bar");
        bar.style.height = `${(count / scale) * 100}%`;
        bars.append(bar);
      });
      const head = el("div", "volume-head");
      head.append(
        el("strong", "", muscleLabel(group)),
        el("span", "hint", t("volume.thisWeek", { sets: setsCountText(counts[counts.length - 1]) }))
      );
      const row = el("div", "volume-row");
      row.append(head);
      if (lowGroups.has(group)) row.append(el("p", "volume-flag", t("volume.lowRow", { sets: setsCountText(lowGroups.get(group)), low })));
      row.append(bars);
      return row;
    })
  );
}

// ---------- Personal records ----------

function renderRecords() {
  const records = Logic.personalRecords(workingEntries());
  renderRecordTicker(records);
  if (records.length === 0) {
    $("records-list").replaceChildren(el("p", "empty", t("records.empty")));
    return;
  }
  const unit = state.unit;
  $("records-list").replaceChildren(
    ...records.map((record) => {
      const head = el("div", "record-head");
      head.append(el("strong", "", exerciseLabel(record.exercise)));
      if (Logic.daysBetween(record.date, today()) < Logic.NEW_RECORD_DAYS) head.append(el("span", "badge", t("records.new")));
      const detail = t("records.best", {
        weight: Logic.formatWeight(record.weight, unit),
        unit,
        reps: repsText(record.reps),
        date: I18n.formatDate(record.date),
      });
      const row = el("div", "record-row");
      row.append(head, el("p", "hint", detail));
      return row;
    })
  );
}

function renderStallSettings() {
  const rows = Logic.MUSCLE_GROUPS.map((group) => {
    const row = el("div", "setting-row");
    const label = el("label", "", muscleLabel(group));
    label.htmlFor = `stall-${group}`;
    const input = el("input");
    input.id = `stall-${group}`;
    input.type = "number";
    input.inputMode = "numeric";
    input.min = "1";
    input.max = "365";
    input.value = stallDaysOf(group);
    input.addEventListener("change", () => onStallDaysChange(group, input));
    row.append(label, input, el("span", "unit", t("unit.days")));
    return row;
  });
  $("stall-settings").replaceChildren(...rows);
}

function onStallDaysChange(group, input) {
  const days = parseInt(input.value, 10);
  const error = Logic.validateStallDays(days);
  $("stall-error").textContent = error ? t("error.withGroup", { group: muscleLabel(group), message: errorText(error) }) : "";
  if (error) {
    input.value = stallDaysOf(group);
    return;
  }
  state.stallDays[group] = days;
  saveState();
  renderPlateaus();
  showToast(t("toast.stallSet", { group: muscleLabel(group), days: I18n.daysText(days) }));
}

function renderExerciseChart() {
  const select = $("progress-exercise");
  const metric = $("progress-metric");
  const names = [...new Set(state.entries.map((e) => e.exercise))].sort(byLabel);
  const previous = select.value;
  select.replaceChildren(...names.map((name) => option(name, exerciseLabel(name))));
  if (names.includes(previous)) select.value = previous;
  const chart = $("exercise-chart");
  if (names.length === 0) {
    select.disabled = true;
    metric.disabled = true;
    chart.replaceChildren(el("p", "empty", t("progress.noExercises")));
    renderOneRepMaxNote(null);
    return;
  }
  select.disabled = false;
  metric.disabled = false;
  const series =
    metric.value === "oneRepMax"
      ? Logic.oneRepMaxSeries(workingEntries(), select.value)
      : Logic.exerciseSeries(workingEntries(), select.value);
  chart.replaceChildren(lineChart(inDisplayUnit(series)));
  renderOneRepMaxNote(Logic.bestOneRepMax(workingEntries(), select.value));
}

// The best estimate for the chosen exercise, and how far to trust it.
function renderOneRepMaxNote(best) {
  const unit = state.unit;
  $("one-rep-max-best").textContent = best
    ? t("progress.oneRepMaxBest", {
        value: Logic.formatWeight(best.value, unit),
        weight: Logic.formatWeight(best.weight, unit),
        reps: repsText(best.reps),
        unit,
        date: I18n.formatDate(best.date),
      })
    : $("progress-exercise").disabled
      ? ""
      : t("progress.oneRepMaxNone", { max: Logic.ONE_REP_MAX_MAX_REPS });
  $("one-rep-max-hint").textContent = $("progress-exercise").disabled ? "" : t("progress.oneRepMaxHint", { max: Logic.ONE_REP_MAX_MAX_REPS });
  $("one-rep-max-about").classList.toggle("hidden", $("progress-exercise").disabled);
}

// Chart data is stored in pounds; convert it to the unit the user picked.
function inDisplayUnit(series) {
  return series.map((point) => ({ date: point.date, value: Number(Logic.formatWeight(point.value, state.unit)) }));
}

function renderBodyweightChart() {
  const series = [...state.bodyweights].sort((a, b) => a.date.localeCompare(b.date)).map((b) => ({ date: b.date, value: b.weight }));
  const chart = $("bodyweight-chart");
  chart.replaceChildren(series.length === 0 ? el("p", "empty", t("progress.noBodyweight")) : lineChart(inDisplayUnit(series)));
}

// ---------- Strength levels ----------

function renderStrength() {
  const select = $("strength-sex");
  select.replaceChildren(option("", t("strength.sexChoose")), ...Logic.STRENGTH_SEXES.map((sex) => option(sex, t(`strength.${sex}`))));
  select.value = state.sex;
  const results = $("strength-results");
  const bodyweight = Logic.latestBodyweight(state.bodyweights);
  if (!state.sex) {
    results.replaceChildren(el("p", "empty", t("strength.needSex")));
  } else if (bodyweight === null) {
    results.replaceChildren(el("p", "empty", t("strength.needBodyweight")));
  } else {
    results.replaceChildren(...Logic.STRENGTH_LIFTS.map((lift) => strengthCard(lift, bodyweight)));
  }
}

function strengthCard(lift, bodyweight) {
  const card = el("div", "strength-card");
  const best = Logic.bestOneRepMax(workingEntries(), lift);
  const result = best && Logic.strengthLevel(state.sex, lift, best.value, bodyweight);
  if (!result) {
    card.append(el("p", "level-name", exerciseLabel(lift)), el("p", "hint", t("strength.notLogged")));
    return card;
  }
  const unit = state.unit;
  const levelName = result.level ? t(`strength.level.${result.level}`) : t("strength.level.start");
  const meter = el("div", "level-meter");
  meter.setAttribute("aria-hidden", "true");
  meter.append(...Logic.STRENGTH_LEVELS.map((level, index) => el("span", index <= result.reached ? "reached" : "")));
  const ratio = result.ratio.toLocaleString(I18n.locale(), { maximumFractionDigits: 2 });
  const detail = t("strength.detail", { value: Logic.formatWeight(best.value, unit), unit, ratio });
  const next = result.next
    ? t("strength.next", {
        level: t(`strength.level.${result.next.level}`),
        weight: Logic.formatWeight(result.next.weight, unit),
        unit,
        more: Logic.formatWeight(result.next.weight - best.value, unit),
      })
    : t("strength.top");
  card.append(el("p", "level-name", `${exerciseLabel(lift)}: ${levelName}`), meter, el("p", "hint", detail), el("p", "hint", next));
  return card;
}

function onStrengthSexChange() {
  state.sex = $("strength-sex").value;
  saveState();
  renderStrength();
}

// A measurement's name for the screen. The older ones with no side say so, next to the new left and right ones.
function measureLabel(name) {
  if (!Logic.MEASUREMENTS.includes(name)) return name; // one the user named themselves
  const label = t(`measure.${name}`);
  return Logic.UNSIDED_MEASUREMENTS.includes(name) ? t("measure.noSide", { name: label }) : label;
}

// "Latest readings: the right side is 0.5 in bigger than the left." for a left or right measurement
// whose other side also has a reading; empty otherwise.
function leftRightText(name) {
  const gap = Logic.leftRightGap(state.measurements, name);
  if (!gap) return "";
  const size = Logic.formatLength(gap.cm, state.unit);
  if (gap.bigger === "same" || Number(size) === 0) return t("measure.compareSame");
  return t(gap.bigger === "right" ? "measure.compareRight" : "measure.compareLeft", { size, unit: Logic.lengthUnitFor(state.unit) });
}

function renderMeasurementChart() {
  const select = $("measure-name");
  const previous = select.value;
  const choices = Logic.measurementChoices(state.measurements, state.customMeasurements);
  select.replaceChildren(...choices.map((name) => option(name, measureLabel(name))));
  if (choices.includes(previous)) select.value = previous;
  const unit = Logic.lengthUnitFor(state.unit);
  $("measure-value").placeholder = t("measure.placeholder", { unit });
  const series = Logic.measurementSeries(state.measurements, select.value).map((point) => ({
    date: point.date,
    value: Number(Logic.formatLength(point.value, state.unit)),
  }));
  $("measure-chart").replaceChildren(
    series.length === 0 ? el("p", "empty", t("measure.none", { name: measureLabel(select.value) })) : lineChart(series, unit),
  );
  $("measure-compare").textContent = leftRightText(select.value);
  renderCustomMeasurements();
}

// ---------- Measurements you name yourself ----------

let editingMeasureName = null;

// Every built-in measurement name as it appears in any language, so a new name cannot copy one.
const builtInMeasureNames = () => Logic.MEASUREMENTS.flatMap((name) => I18n.textInEveryLanguage(`measure.${name}`));

function renderCustomMeasurements() {
  const names = [...state.customMeasurements].sort((a, b) => a.localeCompare(b));
  $("measure-custom-list").replaceChildren(
    ...(names.length === 0
      ? [el("p", "empty", t("measure.customEmpty"))]
      : names.map((name) => (name === editingMeasureName ? editMeasureCard(name) : measureCard(name))))
  );
}

function measureCard(name) {
  const card = el("div", "routine-card");
  const header = el("div", "entry-header");
  header.append(el("strong", "", name));
  const edit = el("button", "link", t("routines.edit"));
  edit.type = "button";
  edit.setAttribute("aria-label", t("measure.editAria", { name }));
  edit.addEventListener("click", () => startEditingMeasure(name));
  const remove = el("button", "link", t("routines.delete"));
  remove.type = "button";
  remove.setAttribute("aria-label", t("measure.deleteAria", { name }));
  remove.addEventListener("click", () => deleteCustomMeasure(name));
  const actions = el("div", "routine-actions");
  actions.append(edit, remove);
  header.append(actions);
  card.append(header);
  return card;
}

function editMeasureCard(name) {
  const card = el("form", "routine-card");
  card.noValidate = true;
  const nameInput = Object.assign(el("input"), { value: name, autocomplete: "off", maxLength: Logic.CUSTOM_MEASUREMENT_MAX_LENGTH });
  const nameLabel = el("label", "", t("routines.name"));
  nameLabel.append(nameInput);
  const error = el("p", "error");
  error.setAttribute("role", "alert");
  const save = el("button", "primary", t("set.save"));
  save.type = "submit";
  const cancel = el("button", "secondary", t("set.cancel"));
  cancel.type = "button";
  cancel.addEventListener("click", stopEditingMeasure);
  card.append(nameLabel, error, save, cancel);
  card.addEventListener("submit", (event) => {
    event.preventDefault();
    renameCustomMeasure(name, nameInput.value, error);
  });
  card.addEventListener("keydown", (event) => {
    if (event.key === "Escape") stopEditingMeasure();
  });
  return card;
}

function startEditingMeasure(name) {
  editingMeasureName = name;
  renderCustomMeasurements();
  document.querySelector("#measure-custom-list input").focus();
}

function stopEditingMeasure() {
  editingMeasureName = null;
  renderCustomMeasurements();
}

function onCustomMeasureSubmit(event) {
  event.preventDefault();
  const name = Logic.normalizeName($("measure-custom-name").value);
  const error = Logic.validateCustomMeasurementName(name, state.customMeasurements, builtInMeasureNames());
  $("measure-custom-error").textContent = errorText(error);
  if (error) return;
  state.customMeasurements = [...state.customMeasurements, name];
  saveState();
  $("measure-custom-name").value = "";
  renderMeasurementChart(); // adds the name to the list ...
  $("measure-name").value = name; // ... and chooses it, ready for its first reading
  renderMeasurementChart();
  showToast(t("toast.measureAdded", { name }));
}

function renameCustomMeasure(name, newName, errorNode) {
  const error = Logic.validateCustomMeasurementName(newName, state.customMeasurements, builtInMeasureNames(), name);
  errorNode.textContent = errorText(error);
  if (error) return;
  const wasChosen = $("measure-name").value === name;
  const result = Logic.renameCustomMeasurement(state, name, newName);
  state.customMeasurements = result.customMeasurements;
  state.measurements = result.measurements;
  editingMeasureName = null;
  saveState();
  renderMeasurementChart();
  if (wasChosen) {
    $("measure-name").value = Logic.normalizeName(newName);
    renderMeasurementChart();
  }
  showToast(t("toast.measureRenamed"));
}

function deleteCustomMeasure(name) {
  const count = state.measurements.filter((m) => m.name === name).length;
  if (!window.confirm(t("measure.deleteConfirm", { name, count }))) return;
  const result = Logic.deleteCustomMeasurement(state, name);
  state.customMeasurements = result.customMeasurements;
  state.measurements = result.measurements;
  saveState();
  renderMeasurementChart();
  showToast(t("toast.measureDeleted", { name }));
}

function onMeasurementSubmit(event) {
  event.preventDefault();
  const name = $("measure-name").value;
  const cm = Logic.lengthToCm(parseFloat($("measure-value").value), state.unit);
  const error = Logic.validateMeasurement(cm);
  $("measure-error").textContent = errorText(error);
  if (error) return;
  state.measurements = Logic.setMeasurement(state.measurements, { date: today(), name, cm });
  saveState();
  $("measure-value").value = "";
  renderMeasurementChart();
  showToast(t("toast.measurementSaved", { name: measureLabel(name) }));
}

function lineChart(series, unit = state.unit) {
  if (series.length < 2) {
    const only = series[0];
    const message = only
      ? t("chart.onePoint", { value: only.value, unit, date: I18n.formatDate(only.date) })
      : t("chart.noData");
    return el("p", "empty", message);
  }
  const width = 320, height = 160, pad = 28;
  const values = series.map((p) => p.value);
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const t0 = Date.parse(series[0].date), t1 = Date.parse(series[series.length - 1].date);
  const x = (p) => pad + ((Date.parse(p.date) - t0) / (t1 - t0 || 1)) * (width - pad * 2);
  const y = (p) => height - pad - ((p.value - min) / span) * (height - pad * 2);

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", t("chart.aria", { from: series[0].value, to: series[series.length - 1].value, unit }));

  const add = (tag, attrs, text) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    svg.append(node);
  };
  add("path", { d: `M${series.map((p) => `${x(p)},${y(p)}`).join(" L")}`, class: "line" });
  for (const p of series) add("circle", { cx: x(p), cy: y(p), r: 3.5, class: "dot" });
  add("text", { x: 4, y: pad, class: "axis" }, `${max}`);
  add("text", { x: 4, y: height - pad + 4, class: "axis" }, `${min}`);
  add("text", { x: pad, y: height - 6, class: "axis" }, I18n.formatShortDate(series[0].date));
  add("text", { x: width - pad, y: height - 6, class: "axis", "text-anchor": "end" }, I18n.formatShortDate(series[series.length - 1].date));
  addPixelVeil(svg, width, height);
  return svg;
}

// A grid of squares over a new chart: they light up grey in a scattered order and vanish, so the chart
// appears pixel by pixel. Pure decoration; the stylesheet does the timing.
function addPixelVeil(svg, width, height) {
  const size = 16;
  const cols = Math.ceil(width / size), rows = Math.ceil(height / size);
  const count = cols * rows;
  const veil = document.createElementNS(SVG_NS, "g");
  veil.setAttribute("class", "pixel-veil");
  veil.setAttribute("aria-hidden", "true");
  for (let i = 0; i < count; i += 1) {
    const cell = document.createElementNS(SVG_NS, "rect");
    cell.setAttribute("x", (i % cols) * size);
    cell.setAttribute("y", Math.floor(i / cols) * size);
    cell.setAttribute("width", size);
    cell.setAttribute("height", size);
    // 53 shares no factor with the cell count here, so this visits every cell once in a scattered order.
    cell.style.animationDelay = `${((i * 53) % count) / count * 0.45}s`;
    veil.append(cell);
  }
  svg.append(veil);
}

// Saves today's bodyweight from a box (replacing one already saved today). Both the Progress tab and the
// Diet section's Weight tab use it, since they share one bodyweight log.
function saveBodyweightFrom(input, errorNode) {
  const weight = parseFloat(input.value);
  const error = weight > 0 && weight < 700 ? "" : "error.bodyweight";
  errorNode.textContent = errorText(error);
  if (error) return;
  const date = today();
  state.bodyweights = state.bodyweights.filter((b) => b.date !== date);
  state.bodyweights.push({ date, weight: Logic.toLb(weight, state.unit) });
  saveState();
  input.value = "";
  renderBodyweightChart();
  renderStrength();
  renderWeight();
  renderPlan();
  showToast(t("toast.bodyweight"));
}

function onBodyweightSubmit(event) {
  event.preventDefault();
  saveBodyweightFrom($("bodyweight"), $("bodyweight-error"));
}

function onDietWeightSubmit(event) {
  event.preventDefault();
  saveBodyweightFrom($("diet-weight"), $("diet-weight-error"));
}

// ---------- Diet: Plan tab ----------

// A weight in the chosen unit as text for a rate, with up to two decimals: 0.25 lb stays "0.25".
function rateText(lbPerWeek) {
  return Logic.fromLb(Math.abs(lbPerWeek), state.unit).toLocaleString(I18n.locale(), { maximumFractionDigits: 2 });
}

const signed = (value, text) => `${value < 0 ? "−" : "+"}${text}`;

// Fills a select with options and keeps its value if it is still one of them.
function setOptions(select, options, value) {
  select.replaceChildren(...options.map(([optionValue, text]) => option(optionValue, text)));
  select.value = value;
}

function renderPlan() {
  const diet = state.diet;
  const unit = state.unit;
  setOptions($("plan-sex"), [["", t("strength.sexChoose")], ["male", t("plan.male")], ["female", t("plan.female")]], state.sex);
  setOptions($("plan-activity"), Object.keys(Logic.ACTIVITY_LEVELS).map((key) => [key, t(`plan.activity.${key}`)]), diet.activity);
  setOptions($("plan-goal"), Logic.DIET_GOALS.map((goal) => [goal, t(`plan.goal.${goal}`)]), diet.goal);
  renderPlanOptions();
  // Pounds go with feet and inches; kilograms with centimetres.
  const imperial = unit === "lb";
  $("plan-height-label").textContent = imperial ? t("plan.heightFeetInches") : t("plan.height", { unit: "cm" });
  $("plan-height-label").htmlFor = imperial ? "plan-feet" : "plan-height";
  $("plan-height-imperial").classList.toggle("hidden", !imperial);
  $("plan-height").classList.toggle("hidden", imperial);
  const age = $("plan-age");
  if (document.activeElement !== age) age.value = diet.age === null ? "" : diet.age;
  const known = diet.heightCm !== null;
  const shown = known ? Logic.cmToFeetInches(diet.heightCm) : null;
  const fields = [
    ["plan-feet", known ? shown.feet : ""],
    ["plan-inches", known ? shown.inches : ""],
    ["plan-height", known ? Logic.formatLength(diet.heightCm, "kg") : ""],
  ];
  for (const [id, value] of fields) if (document.activeElement !== $(id)) $(id).value = value;
  renderPlanResult();
}

function renderPlanResult() {
  const diet = state.diet;
  const unit = state.unit;
  const weightLb = Logic.latestBodyweight(state.bodyweights);
  const plan = Logic.calorieTarget(diet, state.sex, weightLb);
  const box = $("plan-result");
  if (!plan) {
    const missing = [
      !state.sex && t("plan.item.sex"),
      !diet.age && t("plan.item.age"),
      !diet.heightCm && t("plan.item.height"),
      weightLb === null && t("plan.item.weight"),
    ].filter(Boolean);
    box.replaceChildren(el("p", "empty", t("plan.missing", { items: missing.join(", ") })));
    return;
  }
  const rate = rateText(Logic.goalRate(diet));
  const goalLine =
    diet.goal === "maintain"
      ? t("plan.goalLine.maintain")
      : t(`plan.goalLine.${diet.goal}`, { calories: Math.abs(plan.goalChange), rate, unit });
  const card = el("div", "card plan-card");
  card.append(
    el("p", "plan-target", t("plan.target", { calories: plan.target.toLocaleString(I18n.locale()) })),
    el("p", "plan-protein", t("plan.protein", { grams: plan.protein })),
    el("p", "hint", t("plan.maintenance", { calories: plan.maintenance.toLocaleString(I18n.locale()) })),
    el("p", "hint", goalLine)
  );
  if (plan.adjust !== 0) {
    card.append(el("p", "hint", t("plan.adjusted", { change: signed(plan.adjust, Math.abs(plan.adjust)) })));
    const reset = el("button", "secondary", t("plan.resetAdjust"));
    reset.type = "button";
    reset.addEventListener("click", onResetAdjustment);
    card.append(reset);
  }
  if (plan.belowFloor) card.append(el("p", "error", t("plan.belowFloor", { floor: plan.floor.toLocaleString(I18n.locale()) })));
  box.replaceChildren(card);
}

// Reads the Plan tab's boxes into the saved details and redraws the result.
function onPlanChange() {
  const diet = { ...state.diet };
  state.sex = $("plan-sex").value;
  diet.activity = $("plan-activity").value;
  const goalChanged = $("plan-goal").value !== diet.goal;
  diet.goal = $("plan-goal").value;
  diet.pace = goalChanged ? 1 : Math.min(Number($("plan-pace").value), Logic.PACE_LB_PER_WEEK[diet.goal].length - 1);
  if (diet.goal === "maintain") diet.pace = 0;
  let error = "";
  const ageText = $("plan-age").value.trim();
  const imperial = state.unit === "lb";
  const feetText = $("plan-feet").value.trim();
  const inchesText = $("plan-inches").value.trim();
  const heightText = imperial ? `${feetText}${inchesText}` : $("plan-height").value.trim();
  if (ageText === "") {
    diet.age = null;
  } else if (Logic.validateAge(Number(ageText)) === "") {
    diet.age = Number(ageText);
  } else {
    error = "error.age";
  }
  if (heightText === "") {
    diet.heightCm = null;
  } else {
    const cm = imperial ? Logic.feetInchesToCm(parseFloat(feetText), parseFloat(inchesText)) : parseFloat($("plan-height").value);
    if (Logic.validateHeight(cm) === "") diet.heightCm = cm;
    else error = error || "error.height";
  }
  $("plan-error").textContent = errorText(error);
  state.diet = diet;
  saveState();
  renderPlanResult();
  renderPlanOptions();
}

// The goal decides which paces are on offer, so the pace list is redrawn after the goal changes.
function renderPlanOptions() {
  const paces = Logic.PACE_LB_PER_WEEK[state.diet.goal];
  $("plan-pace-row").classList.toggle("hidden", state.diet.goal === "maintain");
  setOptions(
    $("plan-pace"),
    paces.map((lb, index) => [String(index), t("plan.paceOption", { name: t(`plan.pace.${index}`), rate: rateText(lb), unit: state.unit })]),
    String(Math.min(state.diet.pace, paces.length - 1))
  );
}

function onResetAdjustment() {
  state.diet = { ...state.diet, adjust: 0 };
  saveState();
  renderPlanResult();
  showToast(t("toast.adjustReset"));
}

// ---------- Diet: Meals tab ----------

// The foods added to the meal that has not been saved yet.
let mealDraft = [];
// The saved meal loaded into the form for editing, if any, and the food in the list loaded into the food fields.
let editingMealId = null;
let editingFoodIndex = null;
// The meal form stays folded away behind the Add a meal button until it is opened (or a meal is edited).
let mealFormOpen = false;
// How many days the per-day chart covers: 7 or 30, and which nutrient it shows (one of Logic.CHART_NUTRIENTS).
let carbChartDays = 7;
let chartNutrient = "carbs";
// The day whose bar was pressed, as a date, or null when none is.
let carbPickedDate = null;

const mealDate = () => $("meal-date").value || today();

// The month the meal calendar is showing, as { year, month }; null until it is first drawn.
let mealCalendarMonth = null;

function showMealCalendarMonth(change) {
  const shifted = new Date(mealCalendarMonth.year, mealCalendarMonth.month + change, 1);
  mealCalendarMonth = { year: shifted.getFullYear(), month: shifted.getMonth() };
  renderMealCalendar();
}

// Picking a day (here, or from the Today button) shows that day's meals.
function selectMealDay(date) {
  $("meal-date").value = date;
  const [year, month] = date.split("-").map(Number);
  mealCalendarMonth = { year, month: month - 1 };
  renderMeals();
}

// A month of days: every day can be picked, days with meals are filled in, and the picked day has a ring.
function renderMealCalendar() {
  const selected = mealDate();
  if (!mealCalendarMonth) {
    const [year, month] = selected.split("-").map(Number);
    mealCalendarMonth = { year, month: month - 1 };
  }
  const { year, month } = mealCalendarMonth;
  const locale = I18n.locale();
  const weekStart = weekStartDay();
  const mealDates = new Set(state.meals.map((meal) => meal.date));
  const todayDate = today();
  $("meal-calendar-title").textContent = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(new Date(year, month, 1));
  // 4 January 2026 is a Sunday, so it gives the weekday names in order.
  const weekdays = Array.from({ length: 7 }, (_, i) => {
    const name = new Intl.DateTimeFormat(locale, { weekday: "narrow" }).format(new Date(2026, 0, 4 + ((weekStart + i) % 7)));
    return el("span", "weekday", name);
  });
  const days = Logic.monthCells(year, month, weekStart).map((date) => {
    if (!date) return el("span");
    const cell = el("button", "day-cell", String(Number(date.slice(8))));
    cell.type = "button";
    cell.dataset.date = date;
    const logged = mealDates.has(date);
    cell.classList.toggle("has-meals", logged);
    cell.classList.toggle("today", date === todayDate);
    cell.classList.toggle("selected", date === selected);
    cell.setAttribute("aria-pressed", String(date === selected));
    cell.setAttribute("aria-label", t(logged ? "meals.calendarDayMeals" : "meals.calendarDay", { date: I18n.formatDate(date) }));
    cell.addEventListener("click", () => selectMealDay(date));
    return cell;
  });
  $("meal-calendar-grid").replaceChildren(...weekdays, ...days);
  $("meal-day-heading").textContent = I18n.formatDate(selected);
  $("meal-calendar-today").classList.toggle("hidden", selected === todayDate);
}

// A food as text: name, category and carbs, then calories and protein when they were entered.
function foodLine(food) {
  const parts = [
    typeof food.grams === "number"
      ? t("meals.foodLineAmount", { name: food.name, amount: food.grams, category: t(`meals.category.${food.category}`), grams: food.carbs })
      : t("meals.foodLine", { name: food.name, category: t(`meals.category.${food.category}`), grams: food.carbs }),
  ];
  if (typeof food.calories === "number") parts.push(t("meals.mealCalories", { kcal: food.calories }));
  if (typeof food.protein === "number") parts.push(t("meals.mealProtein", { grams: food.protein }));
  if (typeof food.fat === "number") parts.push(t("meals.mealFat", { grams: food.fat }));
  return parts.join(" · ");
}

function renderMeals() {
  if (!$("meal-date").value) $("meal-date").value = today();
  setOptions($("meal-type"), Logic.MEAL_TYPES.map((type) => [type, t(`meals.type.${type}`)]), $("meal-type").value || Logic.MEAL_TYPES[0]);
  setOptions(
    $("meal-food-category"),
    Logic.FOOD_CATEGORIES.map((category) => [category, t(`meals.category.${category}`)]),
    $("meal-food-category").value || Logic.FOOD_CATEGORIES[0]
  );
  const names = state.foodLibrary.map((food) => food.name).sort((a, b) => a.localeCompare(b, I18n.locale()));
  $("meal-food-options").replaceChildren(...names.map((name) => Object.assign(el("option"), { value: name })));

  $("meal-draft").replaceChildren(...mealDraft.map(mealDraftRow));
  const editing = state.meals.find((meal) => meal.id === editingMealId);
  $("meal-editing").classList.toggle("hidden", !editing);
  if (editing) $("meal-editing").textContent = t("meals.editing", { meal: t(`meals.type.${editing.type}`), date: I18n.formatDate(editing.date) });
  $("meal-form-panel").classList.toggle("hidden", !mealFormOpen);
  $("meal-open").classList.toggle("hidden", mealFormOpen);
  $("meal-save").textContent = t(editing ? "meals.saveChanges" : "meals.save");
  $("meal-add-food").textContent = t(editingFoodIndex === null ? "meals.addFood" : "meals.updateFood");
  $("meal-food-cancel").classList.toggle("hidden", editingFoodIndex === null);
  const meals = state.meals.filter((meal) => meal.date === mealDate());
  const eaten = Logic.dayCarbs(state.meals, mealDate());
  const status = Logic.goalStatus(state.carbGoal, eaten);
  $("meal-day-total").textContent = !status
    ? t("meals.total", { grams: eaten })
    : "over" in status
      ? t("meals.totalOver", { grams: eaten, goal: state.carbGoal, over: status.over })
      : t("meals.totalGoal", { grams: eaten, goal: state.carbGoal, left: status.left });
  if (document.activeElement !== $("carb-goal")) $("carb-goal").value = state.carbGoal === null ? "" : state.carbGoal;
  if (document.activeElement !== $("protein-goal")) $("protein-goal").value = state.proteinGoal === null ? "" : state.proteinGoal;
  const planProtein = Logic.calorieTarget(state.diet, state.sex, Logic.latestBodyweight(state.bodyweights));
  $("protein-goal").placeholder = planProtein ? t("meals.proteinGoalPlan", { grams: planProtein.protein }) : "";
  renderDayNutrition();
  renderCarbChart();
  renderEating();
  $("meal-copy-previous").textContent = t("meals.copyPrevious", { date: I18n.formatShortDate(Logic.dayBefore(mealDate())) });
  renderWater();
  renderFavoriteMeals();
  renderMealCalendar();
  $("meal-list").replaceChildren(...(meals.length === 0 ? [el("li", "empty", t("meals.empty"))] : meals.map(mealCard)));
}

// The day's calories and protein, against the Plan tab's target when there is one.
// The daily protein goal in grams: the one typed on this tab, otherwise the Plan tab's target, otherwise none.
function proteinGoal() {
  if (state.proteinGoal !== null) return state.proteinGoal;
  const plan = Logic.calorieTarget(state.diet, state.sex, Logic.latestBodyweight(state.bodyweights));
  return plan ? plan.protein : null;
}

// A day's calories, protein and fat as text lines, against the Plan's targets when there are any, and the
// numbers behind them (null for one that was never entered). The Meals tab and the Today screen both show them.
function dayNutrition(date) {
  const calories = Logic.dayCalories(state.meals, date);
  const protein = Logic.dayProtein(state.meals, date);
  const plan = Logic.calorieTarget(state.diet, state.sex, Logic.latestBodyweight(state.bodyweights));
  const number = (value) => value.toLocaleString(I18n.locale());
  const lines = [];
  if (calories !== null) {
    const status = plan && Logic.goalStatus(plan.target, calories);
    if (!status) lines.push(t("meals.dayCalories", { kcal: number(calories) }));
    else if ("over" in status) lines.push(t("meals.dayCaloriesOver", { kcal: number(calories), target: number(plan.target), over: number(status.over) }));
    else lines.push(t("meals.dayCaloriesTarget", { kcal: number(calories), target: number(plan.target), left: number(status.left) }));
  }
  if (protein !== null) {
    const goal = proteinGoal();
    lines.push(goal === null ? t("meals.dayProtein", { grams: number(protein) }) : t("meals.dayProteinGoal", { grams: number(protein), goal: number(goal) }));
  }
  const fat = Logic.dayFat(state.meals, date);
  if (fat !== null) lines.push(t("meals.dayFat", { grams: number(fat) }));
  return { lines, calories, protein, fat };
}

function renderDayNutrition() {
  const date = mealDate();
  const { lines, calories, protein, fat } = dayNutrition(date);
  $("meal-day-nutrition").replaceChildren(...lines.map((line) => el("p", "meal-total-sub", line)));
  renderMacroSplit(date, calories, protein, fat);
}

// A bar showing the day's calories as carbs, protein and other, with the percents written out underneath.
function renderMacroSplit(date, calories, protein, fat) {
  const split = Logic.macroSplit(Logic.dayCarbs(state.meals, date), protein, calories, fat);
  $("meal-macro-split").classList.toggle("hidden", split === null);
  if (split === null) return;
  const parts = [
    ["carbs", t("meals.splitCarbs")],
    ["protein", t("meals.splitProtein")],
    ...(split.fat === undefined ? [] : [["fat", t("meals.splitFat")]]),
    ["other", t("meals.splitOther")],
  ];
  const bar = el("div", "macro-bar");
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", t(split.fat === undefined ? "meals.splitAria" : "meals.splitAriaFat", split));
  for (const [key] of parts) {
    const piece = el("span", `macro-${key}`);
    piece.style.width = `${split[key]}%`;
    bar.append(piece);
  }
  const legend = el("p", "macro-legend");
  for (const [key, label] of parts) {
    const item = el("span", "macro-legend-item");
    item.append(el("span", `macro-swatch macro-${key}`), `${label} ${split[key]}%`);
    legend.append(item);
  }
  $("meal-macro-split").replaceChildren(el("p", "meal-total-sub", t("meals.splitTitle")), bar, legend);
}

function mealDraftRow(food, index) {
  const change = el("button", "food-edit link", foodLine(food));
  change.type = "button";
  change.setAttribute("aria-label", t("meals.editFoodAria", { food: food.name }));
  change.addEventListener("click", () => onFoodEditStart(index));
  const remove = el("button", "food-remove secondary", "×");
  remove.type = "button";
  remove.setAttribute("aria-label", t("meals.removeFood", { food: food.name }));
  remove.addEventListener("click", () => {
    mealDraft.splice(index, 1);
    // The food being changed may be the one removed, or one before it that shifts the list.
    if (editingFoodIndex === index) clearFoodFields();
    else if (editingFoodIndex !== null && editingFoodIndex > index) editingFoodIndex -= 1;
    renderMeals();
  });
  const row = el("li", "meal-food");
  row.append(change, remove);
  return row;
}

function clearFoodFields() {
  editingFoodIndex = null;
  for (const id of ["meal-food-name", "meal-food-amount", "meal-food-carbs", "meal-food-calories", "meal-food-protein", "meal-food-fat"]) $(id).value = "";
}

// Tapping a food in the list puts it back in the food fields, so its category and carbs can be changed.
function onFoodEditStart(index) {
  const food = mealDraft[index];
  editingFoodIndex = index;
  $("meal-food-name").value = food.name;
  $("meal-food-category").value = food.category;
  $("meal-food-amount").value = typeof food.grams === "number" ? food.grams : "";
  fillFoodNumbers(food);
  $("meal-error").textContent = "";
  renderMeals();
  $("meal-food-carbs").focus();
}

function onFoodEditCancel() {
  clearFoodFields();
  $("meal-error").textContent = "";
  renderMeals();
}

// Loads a saved meal into the form, to change its foods or its type; saving replaces it.
function onMealEditStart(meal) {
  if (mealDraft.length > 0 && editingMealId !== meal.id && !window.confirm(t("meals.editDiscard"))) return;
  mealDraft = meal.foods.map((food) => ({ ...food }));
  editingMealId = meal.id;
  clearFoodFields();
  $("meal-error").textContent = "";
  $("meal-type").value = meal.type;
  $("meal-note").value = meal.note || "";
  mealFormOpen = true;
  renderMeals();
  $("meal-form").scrollIntoView({ block: "start" });
}

function onMealFormOpen() {
  mealFormOpen = true;
  renderMeals();
  $("meal-food-name").focus();
}

// Empties the form back to a blank new meal and folds it away.
function resetMealForm() {
  mealFormOpen = false;
  mealDraft = [];
  editingMealId = null;
  clearFoodFields();
  $("meal-note").value = "";
  $("meal-error").textContent = "";
}

// Cancel asks first when a new meal already has foods, so they are not lost to a stray tap.
function onMealFormCancel() {
  if (editingMealId === null && mealDraft.length > 0 && !window.confirm(t("meals.discardConfirm"))) return;
  resetMealForm();
  renderMeals();
}

// The saved meals whose details are showing. Everything else shows one line, so a long day stays short.
const expandedMealIds = new Set();

function mealCard(meal) {
  const label = t(`meals.type.${meal.type}`);
  const calories = Logic.mealCalories(meal);
  const protein = Logic.mealProtein(meal);
  const fat = Logic.mealFat(meal);
  const totals = [
    t("meals.mealCarbs", { grams: Logic.mealCarbs(meal) }),
    ...(calories === null ? [] : [t("meals.mealCalories", { kcal: calories })]),
    ...(protein === null ? [] : [t("meals.mealProtein", { grams: protein })]),
    ...(fat === null ? [] : [t("meals.mealFat", { grams: fat })]),
  ];
  const remove = el("button", "secondary", t("meals.delete"));
  remove.type = "button";
  remove.setAttribute("aria-label", t("meals.deleteAria", { meal: label }));
  remove.addEventListener("click", () => onMealDelete(meal.id));
  const change = el("button", "meal-edit secondary", t("meals.edit"));
  change.type = "button";
  change.setAttribute("aria-label", t("meals.editAria", { meal: label }));
  change.addEventListener("click", () => onMealEditStart(meal));
  const favorite = el("button", "meal-favorite secondary", t("meals.favoriteSave"));
  favorite.type = "button";
  favorite.setAttribute("aria-label", t("meals.favoriteSaveAria", { meal: label }));
  favorite.addEventListener("click", () => onFavoriteSave(meal));
  const actions = el("div", "meal-actions");
  actions.append(change, remove, favorite);

  // The one line that stays visible: the meal, its calories when entered, and its carbs.
  const summaryParts = [label, ...(calories === null ? [] : [totals[1]]), totals[0]];
  const toggle = el("button", "meal-toggle", summaryParts.join(" · "));
  toggle.type = "button";
  const body = el("div", "meal-body");
  const foods = el("ul", "meal-foods");
  foods.append(...meal.foods.map((food) => el("li", "meal-food", foodLine(food))));
  body.append(el("p", "meal-totals", totals.join(" · ")), foods);
  if (meal.note) body.append(el("p", "meal-note", meal.note));
  body.append(actions);

  const card = el("li", "meal");
  const setOpen = (open) => {
    card.classList.toggle("expanded", open);
    toggle.setAttribute("aria-expanded", String(open));
    body.hidden = !open;
  };
  setOpen(expandedMealIds.has(meal.id));
  toggle.addEventListener("click", () => {
    const open = !card.classList.contains("expanded");
    if (open) expandedMealIds.add(meal.id);
    else expandedMealIds.delete(meal.id);
    setOpen(open);
  });
  card.append(toggle, body);
  return card;
}

// Typing a food you have used before fills in its category and carbs.
// Puts a food's numbers in the four boxes; a number the food does not have leaves its box empty.
function fillFoodNumbers({ carbs, calories, protein, fat }) {
  const show = (value) => (typeof value === "number" ? value : "");
  $("meal-food-carbs").value = show(carbs);
  $("meal-food-calories").value = show(calories);
  $("meal-food-protein").value = show(protein);
  $("meal-food-fat").value = show(fat);
}

const knownFoodTyped = () => {
  const typed = Logic.normalizeName($("meal-food-name").value).toLowerCase();
  return state.foodLibrary.find((food) => food.name.toLowerCase() === typed);
};

// A remembered food fills in its category. With an amount already typed, its numbers are scaled to that amount;
// otherwise they are the ones from last time, along with that amount.
function onMealFoodNameInput() {
  const known = knownFoodTyped();
  if (!known) return;
  $("meal-food-category").value = known.category;
  const amount = parseFloat($("meal-food-amount").value);
  const scaled = Logic.scaleFood(known, amount);
  if (scaled) {
    fillFoodNumbers(scaled);
    return;
  }
  fillFoodNumbers(known);
  if (!(amount > 0)) $("meal-food-amount").value = typeof known.grams === "number" ? known.grams : "";
}

// Changing the amount of a remembered food, saved with an amount before, scales its numbers to match.
function onMealFoodAmountInput() {
  const known = knownFoodTyped();
  const scaled = known && Logic.scaleFood(known, parseFloat($("meal-food-amount").value));
  if (scaled) fillFoodNumbers(scaled);
}

// Adds the food in the fields to the meal being built. Returns true when it was added.
function addFoodToMeal() {
  const numberIn = (id) => ($(id).value.trim() === "" ? null : Number($(id).value));
  const food = {
    name: Logic.normalizeName($("meal-food-name").value),
    category: $("meal-food-category").value,
    carbs: numberIn("meal-food-carbs"),
    calories: numberIn("meal-food-calories"),
    protein: numberIn("meal-food-protein"),
    fat: numberIn("meal-food-fat"),
    grams: numberIn("meal-food-amount"),
  };
  const error = Logic.validateFood(food);
  $("meal-error").textContent = errorText(error);
  if (error) return false;
  const entry = Logic.foodFields({ ...food, carbs: food.carbs === null ? 0 : food.carbs });
  if (editingFoodIndex === null) mealDraft.push(entry);
  else mealDraft[editingFoodIndex] = entry;
  clearFoodFields();
  renderMeals();
  $("meal-food-name").focus();
  return true;
}

function onMealAddFood(event) {
  event.preventDefault();
  addFoodToMeal();
}

function onMealSave() {
  // A food typed but not yet added still counts, so nothing typed is lost.
  if ($("meal-food-name").value.trim() !== "" && !addFoodToMeal()) return;
  const error = mealDraft.length === 0 ? "error.mealEmpty" : "";
  $("meal-error").textContent = errorText(error);
  if (error) return;
  const type = $("meal-type").value;
  const editing = editingMealId !== null;
  const note = Logic.cleanMealNote($("meal-note").value);
  state.meals = editing
    ? Logic.replaceMeal(state.meals, editingMealId, { type, foods: mealDraft, note })
    : [...state.meals, { id: String(Date.now()), date: mealDate(), type, foods: mealDraft, ...(note ? { note } : {}) }];
  for (const food of mealDraft) state.foodLibrary = Logic.rememberFood(state.foodLibrary, food);
  resetMealForm();
  saveState();
  renderMeals();
  showToast(t(editing ? "meals.updated" : "meals.saved"));
}

// The day's glasses of water, against the goal when there is one.
function renderWater() {
  const glasses = state.water[mealDate()] || 0;
  $("water-count").textContent =
    state.waterGoal === null ? t("water.count", { count: glasses }) : t("water.countGoal", { count: glasses, goal: state.waterGoal });
  $("water-minus").disabled = glasses === 0;
  if (document.activeElement !== $("water-goal")) $("water-goal").value = state.waterGoal === null ? "" : state.waterGoal;
}

function onWaterChange(change) {
  changeWaterOn(mealDate(), change);
}

function changeWaterOn(date, change) {
  state.water = Logic.changeWater(state.water, date, change);
  saveState();
  renderWater();
}

function onWaterGoalSave(event) {
  event.preventDefault();
  const text = $("water-goal").value.trim();
  const goal = text === "" ? null : Number(text);
  const error = Logic.validateWaterGoal(goal);
  $("water-goal-error").textContent = errorText(error);
  if (error) return;
  state.waterGoal = goal;
  saveState();
  renderWater();
  showToast(t(goal === null ? "meals.goalRemoved" : "meals.goalSaved"));
}

// The saved favorite meals, each with a button that adds it to the chosen day.
function renderFavoriteMeals() {
  $("favorite-meals").classList.toggle("hidden", state.favoriteMeals.length === 0);
  const date = I18n.formatShortDate(mealDate());
  const sorted = [...state.favoriteMeals].sort((a, b) => a.name.localeCompare(b.name, I18n.locale()));
  $("favorite-list").replaceChildren(
    ...sorted.map((favorite) => {
      const add = el("button", "meal-edit secondary", t("meals.favoriteAdd", { date }));
      add.type = "button";
      add.setAttribute("aria-label", t("meals.favoriteAddAria", { name: favorite.name, date }));
      add.addEventListener("click", () => onFavoriteAdd(favorite.id));
      const remove = el("button", "secondary", t("meals.favoriteRemove"));
      remove.type = "button";
      remove.setAttribute("aria-label", t("meals.favoriteRemoveAria", { name: favorite.name }));
      remove.addEventListener("click", () => onFavoriteRemove(favorite.id));
      const actions = el("div", "meal-actions");
      actions.append(add, remove);
      const head = el("div", "meal-head");
      head.append(el("strong", "", `${favorite.name} · ${t(`meals.type.${favorite.type}`)}`), actions);
      const foods = el("ul", "meal-foods");
      foods.append(...favorite.foods.map((food) => el("li", "meal-food", foodLine(food))));
      const card = el("li", "meal");
      card.append(head, foods);
      return card;
    })
  );
}

// Asks for a name, then keeps the meal as a favorite. Cancelling or an empty name saves nothing.
function onFavoriteSave(meal) {
  const asked = window.prompt(t("meals.favoritePrompt"), Logic.defaultFavoriteName(meal));
  const name = asked === null ? "" : Logic.normalizeName(asked);
  if (name === "") return;
  state.favoriteMeals = Logic.saveFavoriteMeal(state.favoriteMeals, name, meal, String(Date.now()));
  saveState();
  renderMeals();
  showToast(t("meals.favoriteSaved", { name: name.slice(0, 40) }));
}

function onFavoriteAdd(id) {
  const favorite = state.favoriteMeals.find((known) => known.id === id);
  if (!favorite) return;
  state.meals = [...state.meals, Logic.mealFromFavorite(favorite, mealDate(), String(Date.now()))];
  saveState();
  renderMeals();
  showToast(t("meals.favoriteAdded", { name: favorite.name }));
}

function onFavoriteRemove(id) {
  if (!window.confirm(t("meals.favoriteRemoveConfirm"))) return;
  state.favoriteMeals = state.favoriteMeals.filter((favorite) => favorite.id !== id);
  saveState();
  renderMeals();
  showToast(t("meals.favoriteRemoved"));
}

// Adds the meals logged the day before the chosen day to the chosen day, for days that repeat. Meals already
// on the chosen day stay, and pressing it again adds the copies again.
function onMealCopyPrevious() {
  const from = Logic.dayBefore(mealDate());
  const copies = Logic.copyMealsToDay(state.meals, from, mealDate(), String(Date.now()));
  const date = I18n.formatShortDate(from);
  if (copies.length === 0) {
    showToast(t("meals.copyNothing", { date }));
    return;
  }
  state.meals = [...state.meals, ...copies];
  saveState();
  renderMeals();
  showToast(t("meals.copied", { date }));
}

// The words that change with the chart's nutrient, as translation keys. Carbs keep the keys they always had.
const CHART_TEXT = {
  carbs: { heading: "meals.chartHeading", empty: "meals.chartEmpty", aria: "meals.chartAria", goal: "meals.chartGoal", detail: "meals.chartDetail" },
  protein: { heading: "meals.chartHeadingProtein", empty: "meals.chartEmptyProtein", aria: "meals.chartAriaProtein", goal: "meals.chartGoal", detail: "meals.chartDetailProtein" },
  calories: { heading: "meals.chartHeadingCalories", empty: "meals.chartEmptyCalories", aria: "meals.chartAriaCalories", goal: "meals.chartGoalKcal", detail: "meals.chartDetailCalories" },
  fat: { heading: "meals.chartHeadingFat", empty: "meals.chartEmptyFat", aria: "meals.chartAriaFat", goal: "meals.chartGoal", detail: "meals.chartDetailFat" },
};

// The goal line for the chart's nutrient: the carbs goal from this tab, or the Plan tab's protein or calorie target.
// Fat has no goal, since the Plan does not set one.
function chartGoal() {
  if (chartNutrient === "carbs") return state.carbGoal;
  if (chartNutrient === "fat") return null;
  if (chartNutrient === "protein") return proteinGoal();
  const plan = Logic.calorieTarget(state.diet, state.sex, Logic.latestBodyweight(state.bodyweights));
  return plan ? plan.target : null;
}

// Average calories, protein, carbs and fat on days with a workout and on days without, over the last 30 days.
function renderEating() {
  const eating = Logic.eatingByDayKind(state.entries, state.meals, today(), Logic.EATING_DAYS);
  $("eating-hint").textContent = t("eating.hint", { days: Logic.EATING_DAYS });
  const logged = eating.training.days + eating.rest.days;
  const rows = [
    ["calories", "meals.calories"],
    ["protein", "meals.protein"],
    ["carbs", "meals.carbs"],
    ["fat", "meals.fat"],
  ].filter(([nutrient]) => eating.training[nutrient] !== null || eating.rest[nutrient] !== null);
  const note = $("eating-note");
  if (logged === 0 || rows.length === 0) {
    $("eating-compare").replaceChildren(el("p", "empty", t("eating.empty")));
    note.classList.add("hidden");
    return;
  }
  const number = (value) => (value === null ? "—" : value.toLocaleString(I18n.locale()));
  const difference = (a, b) => (a === null || b === null ? "—" : `${a - b > 0 ? "+" : a - b < 0 ? "−" : ""}${Math.abs(a - b).toLocaleString(I18n.locale())}`);
  const head = (label, count) => {
    const cell = el("span", "head", label);
    if (count !== null) cell.append(el("small", "", I18n.daysText(count)));
    return cell;
  };
  const cells = [el("span"), head(t("eating.training"), eating.training.days), head(t("eating.rest"), eating.rest.days), head(t("eating.diff"), null)];
  for (const [nutrient, label] of rows) {
    cells.push(
      el("span", "", t(label)),
      el("span", "num", number(eating.training[nutrient])),
      el("span", "num", number(eating.rest[nutrient])),
      el("span", "num", difference(eating.training[nutrient], eating.rest[nutrient]))
    );
  }
  const table = el("div", "eating-table");
  table.append(...cells);
  $("eating-compare").replaceChildren(table);
  const fewest = Math.min(eating.training.days, eating.rest.days);
  note.classList.toggle("hidden", fewest >= 3);
  note.textContent = t(fewest === 0 ? "eating.needBoth" : "eating.fewDays");
}

function renderCarbChart() {
  for (const button of document.querySelectorAll("#tab-meals [data-days]")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.days) === carbChartDays));
  }
  for (const button of document.querySelectorAll("#tab-meals [data-nutrient]")) {
    button.setAttribute("aria-pressed", String(button.dataset.nutrient === chartNutrient));
  }
  $("carb-chart-heading").textContent = t(CHART_TEXT[chartNutrient].heading);
  const days = Logic.nutrientByDay(state.meals, today(), carbChartDays, chartNutrient);
  const picked = days.find((day) => day.date === carbPickedDate && day.value > 0);
  $("carb-chart").replaceChildren(
    days.some((day) => day.value > 0) ? barChart(days, chartGoal(), picked) : el("p", "empty", t(CHART_TEXT[chartNutrient].empty))
  );
  $("carb-chart-detail").textContent = picked ? carbDayText(picked) : "";
  renderOnTarget(days);
}

// Under the chart: how many of the days shown were close to the chart's goal (the carbs goal, or the Plan's
// protein or calorie target). Fat has no goal, so it shows nothing.
function renderOnTarget(days) {
  const goal = chartGoal();
  const show = goal !== null && days.some((day) => day.value > 0);
  $("carb-chart-target").classList.toggle("hidden", !show);
  if (!show) return;
  $("carb-chart-target").textContent = t(chartNutrient === "calories" ? "meals.onTarget" : "meals.onTargetGrams", {
    count: Logic.daysOnTarget(days, goal),
    days: days.length,
    percent: Logic.ON_TARGET_TOLERANCE * 100,
    target: goal.toLocaleString(I18n.locale()),
  });
}

const carbDayText = (day) =>
  t(CHART_TEXT[chartNutrient].detail, { date: I18n.formatDate(day.date), grams: day.value, kcal: day.value.toLocaleString(I18n.locale()) });

// One bar per day, with the goal as a dashed line when there is one. Pressing a bar picks that day.
function barChart(days, goal, picked) {
  const width = 320, height = 160, pad = 28;
  const max = Math.max(goal || 0, ...days.map((day) => day.value || 0));
  const y = (value) => height - pad - (value / max) * (height - pad * 2);
  const slot = (width - pad * 2) / days.length;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", t(CHART_TEXT[chartNutrient].aria, { days: days.length }));
  const add = (tag, attrs, text) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    svg.append(node);
  };
  days.forEach((day, index) => {
    // A day with nothing entered (null) gets no bar at all, rather than a bar of zero.
    if (day.value === null) return;
    add("rect", {
      x: pad + index * slot + slot * 0.15,
      y: y(day.value),
      width: slot * 0.7,
      height: height - pad - y(day.value),
      class: picked && picked.date === day.date ? "bar selected" : "bar",
    });
  });
  // A full-height strip over each day with a bar, so even a short bar is easy to press. Empty days have none.
  days.forEach((day, index) => {
    if (!day.value) return;
    add("rect", {
      x: pad + index * slot,
      y: 0,
      width: slot,
      height: height - pad,
      class: "bar-hit",
      "data-date": day.date,
      tabindex: 0,
      role: "button",
      "aria-label": carbDayText(day),
    });
  });
  if (goal) {
    add("line", { x1: pad, x2: width - pad, y1: y(goal), y2: y(goal), class: "goal-line" });
    // The label sits on its own background, so a tall bar behind it cannot hide it.
    const label = t(CHART_TEXT[chartNutrient].goal, { goal });
    const labelWidth = label.length * 6.5 + 12;
    add("rect", { x: width - pad - labelWidth, y: y(goal) - 22, width: labelWidth, height: 18, rx: 4, class: "goal-label-bg" });
    add("text", { x: width - pad - 6, y: y(goal) - 9, class: "axis goal-label", "text-anchor": "end" }, label);
  }
  add("text", { x: 4, y: pad, class: "axis" }, `${max}`);
  add("text", { x: 4, y: height - pad + 4, class: "axis" }, "0");
  add("text", { x: pad, y: height - 6, class: "axis" }, I18n.formatShortDate(days[0].date));
  add("text", { x: width - pad, y: height - 6, class: "axis", "text-anchor": "end" }, I18n.formatShortDate(days[days.length - 1].date));
  svg.addEventListener("click", onCarbBarPress);
  svg.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onCarbBarPress(event);
    }
  });
  return svg;
}

function onCarbBarPress(event) {
  const strip = event.target.closest(".bar-hit");
  if (!strip) return;
  carbPickedDate = strip.dataset.date;
  renderCarbChart();
  // The chart is drawn again, so a keyboard user keeps their place on the same day.
  if (event.type === "keydown") $("carb-chart").querySelector(`.bar-hit[data-date="${carbPickedDate}"]`).focus();
}

function onCarbRangeChange(event) {
  carbChartDays = Number(event.currentTarget.dataset.days);
  carbPickedDate = null;
  renderCarbChart();
}

function onChartNutrientChange(event) {
  chartNutrient = event.currentTarget.dataset.nutrient;
  renderCarbChart();
}

function onProteinGoalSave(event) {
  event.preventDefault();
  const text = $("protein-goal").value.trim();
  const goal = text === "" ? null : Number(text);
  const error = Logic.validateProteinGoal(goal);
  $("protein-goal-error").textContent = errorText(error);
  if (error) return;
  state.proteinGoal = goal;
  saveState();
  renderMeals();
  showToast(t(goal === null ? "meals.goalRemoved" : "meals.goalSaved"));
}

function onCarbGoalSave(event) {
  event.preventDefault();
  const text = $("carb-goal").value.trim();
  const goal = text === "" ? null : Number(text);
  const error = Logic.validateCarbGoal(goal);
  $("carb-goal-error").textContent = errorText(error);
  if (error) return;
  state.carbGoal = goal;
  saveState();
  renderMeals();
  showToast(t(goal === null ? "meals.goalRemoved" : "meals.goalSaved"));
}

function onMealDelete(id) {
  if (!window.confirm(t("meals.deleteConfirm"))) return;
  state.meals = state.meals.filter((meal) => meal.id !== id);
  if (id === editingMealId) resetMealForm();
  saveState();
  renderMeals();
  showToast(t("meals.deleted"));
}

// ---------- Diet: Weight tab ----------

function renderWeight() {
  const chart = $("diet-weight-chart");
  const series = [...state.bodyweights].sort((a, b) => a.date.localeCompare(b.date)).map((b) => ({ date: b.date, value: b.weight }));
  chart.replaceChildren(series.length === 0 ? el("p", "empty", t("progress.noBodyweight")) : lineChart(inDisplayUnit(series)));
  $("diet-weight").placeholder = t("progress.bodyweightPlaceholder", { unit: state.unit });
  renderWeeklyCheck();
}

// What was eaten over the same stretch of days as the weight trend, so the weight change can be read against it.
function eatingLine(trend) {
  const eaten = Logic.averageCalories(state.meals, trend.from, trend.to);
  if (eaten === null) return el("p", "hint", t("check.eatingNone"));
  const plan = Logic.calorieTarget(state.diet, state.sex, Logic.latestBodyweight(state.bodyweights));
  const kcal = eaten.average.toLocaleString(I18n.locale());
  return el(
    "p",
    "",
    plan
      ? t("check.eatingTarget", { kcal, days: eaten.days, target: plan.target.toLocaleString(I18n.locale()) })
      : t("check.eating", { kcal, days: eaten.days })
  );
}

function renderWeeklyCheck() {
  const unit = state.unit;
  const trend = Logic.weightTrend(state.bodyweights, today());
  const box = $("diet-check");
  if (!trend) {
    const recent = state.bodyweights.filter((b) => Logic.daysBetween(b.date, today()) >= 0 && Logic.daysBetween(b.date, today()) <= 21).length;
    box.replaceChildren(el("p", "empty", t("check.needMore", { count: recent })));
    return;
  }
  const goalPerWeek = Logic.goalRate(state.diet);
  const goalText = goalPerWeek === 0 ? t("check.goal.maintain") : t(goalPerWeek > 0 ? "check.goal.bulk" : "check.goal.cut", { rate: rateText(goalPerWeek), unit });
  const card = el("div", "card plan-card");
  card.append(
    el("p", "", t("check.trend", { days: trend.days, count: trend.count, change: signed(trend.perWeek, rateText(trend.perWeek)), unit })),
    el("p", "hint", t("check.goal", { goal: goalText })),
    eatingLine(trend)
  );
  const suggestion = Logic.adjustmentSuggestion(goalPerWeek, trend.perWeek);
  if (suggestion.status === "onTrack") {
    card.append(el("p", "plan-protein", t("check.onTrack")));
  } else {
    const calories = Math.abs(suggestion.change);
    card.append(el("p", "plan-protein", t(suggestion.change > 0 ? "check.eatMore" : "check.eatLess", { calories })));
    if (Logic.calorieTarget(state.diet, state.sex, Logic.latestBodyweight(state.bodyweights))) {
      const apply = el("button", "primary", t("check.apply", { change: signed(suggestion.change, calories) }));
      apply.type = "button";
      apply.addEventListener("click", () => onApplyAdjustment(suggestion.change));
      card.append(apply);
    } else {
      card.append(el("p", "hint", t("check.fillPlan")));
    }
  }
  card.append(el("p", "hint", t("check.patience")));
  box.replaceChildren(card);
}

function onApplyAdjustment(change) {
  const adjust = Math.max(-2 * Logic.MAX_ADJUSTMENT, Math.min(2 * Logic.MAX_ADJUSTMENT, state.diet.adjust + change));
  state.diet = { ...state.diet, adjust };
  saveState();
  renderWeeklyCheck();
  renderPlanResult();
  showToast(t("toast.adjustApplied", { change: signed(change, Math.abs(change)) }));
}

// ---------- Monthly recap ----------

// The month the recap panel shows, as { year, month } (month counts from 0); set when the panel opens.
let recapMonth = null;

function currentMonth() {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

const monthRecap = ({ year, month }) =>
  Logic.monthlyRecap(state.entries, year, month, {
    muscleOf,
    weekStart: weekStartDay(),
    goal: state.weeklyGoal,
    bodyweights: state.bodyweights,
    today: today(),
  });

// The recap as [label, value] pairs in the language shown, for the panel and for sharing.
function recapLines(recap) {
  const unit = state.unit;
  const weight = (lb) => `${Logic.formatWeight(lb, unit)}`;
  const records = recap.records.slice(0, 3).map((r) => `${exerciseLabel(r.exercise)} ${weight(r.weight)} ${unit}`);
  if (recap.records.length > 3) records.push(t("recap.recordsMore", { n: recap.records.length - 3 }));
  const lines = [
    [t("recap.workouts"), t("recap.workoutsValue", { count: recap.workouts, prev: recap.workoutsPrevious })],
    [t("recap.sets"), String(recap.sets)],
    [t("recap.volume"), `${Number(weight(recap.volumeLb)).toLocaleString(I18n.locale())} ${unit}`],
    [t("recap.records"), records.length > 0 ? records.join(", ") : t("recap.recordsNone")],
  ];
  if (recap.topGroup) {
    lines.push([t("recap.topGroup"), t("recap.topGroupValue", { group: muscleLabel(recap.topGroup.group), sets: setsCountText(recap.topGroup.sets) })]);
  }
  if (recap.improved) {
    const { exercise, percent, previous, weight: top } = recap.improved;
    lines.push([t("recap.improved"), t("recap.improvedValue", { exercise: exerciseLabel(exercise), percent: percent.toFixed(percent < 10 ? 1 : 0), from: weight(previous), to: weight(top), unit })]);
  }
  if (recap.goalWeeks) lines.push([t("recap.goalWeeks"), t("recap.goalWeeksValue", recap.goalWeeks)]);
  if (recap.bodyweight) {
    const { from, to, count } = recap.bodyweight;
    const change = `${to >= from ? "+" : "−"}${Logic.formatWeight(Math.abs(to - from), unit)}`;
    lines.push([t("recap.bodyweight"), count > 1 ? t("recap.bodyweightChange", { change, unit, from: weight(from), to: weight(to) }) : `${weight(to)} ${unit}`]);
  }
  return lines;
}

function recapMonthName() {
  return new Intl.DateTimeFormat(I18n.locale(), { month: "long", year: "numeric" }).format(new Date(recapMonth.year, recapMonth.month, 1));
}

// The month's recap with arrows to step between months: back as far as the first month with a workout,
// forward to this month.
function renderRecap() {
  if (!recapMonth) recapMonth = currentMonth();
  const name = recapMonthName();
  $("recap-title").textContent = name;
  const recap = monthRecap(recapMonth);
  const now = currentMonth();
  const dates = workingEntries().map((entry) => entry.date).sort();
  const earliest = dates.length > 0 ? { year: Number(dates[0].slice(0, 4)), month: Number(dates[0].slice(5, 7)) - 1 } : now;
  const index = ({ year, month }) => year * 12 + month;
  $("recap-prev").disabled = index(recapMonth) <= index(earliest);
  $("recap-next").disabled = index(recapMonth) >= index(now);
  const empty = recap.workouts === 0;
  $("recap-empty").classList.toggle("hidden", !empty);
  $("recap-empty").textContent = empty ? t("recap.empty", { month: name }) : "";
  $("recap-share").classList.toggle("hidden", empty);
  $("recap-list").replaceChildren(
    ...(empty
      ? []
      : recapLines(recap).map(([label, value]) => {
          const item = el("li");
          item.append(el("span", "", label), el("strong", "", value));
          return item;
        }))
  );
}

function showRecapMonth(change) {
  const shifted = new Date(recapMonth.year, recapMonth.month + change, 1);
  recapMonth = { year: shifted.getFullYear(), month: shifted.getMonth() };
  renderRecap();
}

function onRecapShare() {
  const lines = recapLines(monthRecap(recapMonth)).map(([label, value]) => `${label}: ${value}`);
  return shareText([t("recap.shareHeading", { month: recapMonthName() }), ...lines].join("\n"));
}

// ---------- Progress dashboard ----------

// One short line on each card, so the Progress tab shows how you are doing before you open anything.
function dashboardStats() {
  const unit = state.unit;
  const stats = {};
  const records = Logic.personalRecords(workingEntries());
  if (records.length > 0) stats.records = `${exerciseLabel(records[0].exercise)} · ${Logic.formatWeight(records[0].weight, unit)} ${unit}`;
  const { groups } = Logic.weeklyVolume(workingEntries(), muscleOf, today(), weekStartDay());
  const setsThisWeek = groups.reduce((sum, g) => sum + g.counts[g.counts.length - 1], 0);
  if (groups.length > 0) stats.volume = t("volume.thisWeek", { sets: setsCountText(setsThisWeek) });
  // Groups under the band last week matter more than this week's count, which is still growing.
  const lowCount = Logic.lowVolumeGroups(groups).length;
  if (lowCount > 0) stats.volume = t("volume.lowCard", { low: Logic.VOLUME_RANGE.low, count: lowCount });
  const plateaus = Logic.plateauHistory(workingEntries(), muscleOf, today(), stallDaysOf);
  const stalledNow = plateaus.filter(({ plateaus: list }) => list.some((p) => p.end === null)).map(({ group }) => muscleLabel(group));
  const plateauCount = plateaus.reduce((sum, { plateaus: list }) => sum + list.length, 0);
  if (stalledNow.length > 0) stats.plateaus = t("plateauHistory.cardOngoing", { groups: stalledNow.join(", ") });
  else if (plateauCount > 0) stats.plateaus = t("plateauHistory.cardCount", { count: plateauCount });
  const thisMonth = currentMonth();
  const monthWorkouts = monthRecap(thisMonth).workouts;
  if (monthWorkouts > 0) stats.recap = t("recap.cardStat", { count: monthWorkouts });
  const bodyweight = Logic.latestBodyweight(state.bodyweights);
  if (bodyweight !== null) stats.body = `${Logic.formatWeight(bodyweight, unit)} ${unit}`;
  if (state.sex && bodyweight !== null) {
    const levels = Logic.STRENGTH_LIFTS.map((lift) => {
      const best = Logic.bestOneRepMax(workingEntries(), lift);
      return { lift, result: best && Logic.strengthLevel(state.sex, lift, best.value, bodyweight) };
    }).filter((item) => item.result);
    if (levels.length > 0) {
      const top = levels.reduce((a, b) => (b.result.reached > a.result.reached ? b : a));
      stats.strength = `${exerciseLabel(top.lift)}: ${top.result.level ? t(`strength.level.${top.result.level}`) : t("strength.level.start")}`;
    }
  }
  return stats;
}

function renderDashboardCards() {
  const stats = dashboardStats();
  for (const card of document.querySelectorAll("#progress-home .dash-card")) {
    $(`dash-stat-${card.dataset.panel}`).textContent = stats[card.dataset.panel] || "";
  }
}

// A tab built from cards is either its home (the cards) or one detail panel opened from a card.
// Passing null shows the home. Each home is `${tab}-home` and each panel is `panel-${name}`.
function showPanel(tab, name) {
  $(`${tab}-home`).classList.toggle("hidden", name !== null);
  for (const panel of $(`tab-${tab}`).querySelectorAll(".detail-panel")) panel.classList.toggle("hidden", panel.id !== `panel-${name}`);
  window.scrollTo(0, 0);
}

function showProgressPanel(name) {
  if (name === "recap") recapMonth = currentMonth();
  showPanel("progress", name);
  if (name === "recap") renderRecap();
  if (name === null) renderDashboardCards();
}

// Back from any panel returns to its tab's cards, freshly drawn.
function closePanel(tab) {
  if (tab === "progress") showProgressPanel(null);
  else {
    showPanel(tab, null);
    if (tab === "routines") renderRoutines();
    if (tab === "log") renderToday();
    if (tab === "history") renderHistory();
  }
}

function renderProgress() {
  renderDashboardCards();
  renderRecap();
  renderPlateauHistory();
  renderPlateaus();
  renderVolume();
  renderRecords();
  renderStallSettings();
  renderExerciseChart();
  renderBodyweightChart();
  renderStrength();
  renderMeasurementChart();
}

// The endless marquee at the top of the Progress tab: every personal record, newest first, scrolling by.
// The list is drawn twice so the loop is seamless; screen readers get only the first copy.
function renderRecordTicker(records) {
  $("record-ticker").classList.toggle("hidden", records.length === 0);
  const unit = state.unit;
  const items = () => records.map((record) => {
    const item = el("li", "marquee-item");
    item.append(el("strong", "", exerciseLabel(record.exercise)), ` ${Logic.formatWeight(record.weight, unit)} ${unit} × ${repsText(record.reps)}`);
    if (Logic.daysBetween(record.date, today()) < Logic.NEW_RECORD_DAYS) item.append(el("span", "badge", t("records.new")));
    return item;
  });
  $("record-ticker-list").replaceChildren(...items());
  $("record-ticker-copy").replaceChildren(...items());
  // About four seconds per record, so the speed stays the same however many there are.
  $("record-ticker").style.setProperty("--marquee-duration", `${Math.max(12, records.length * 4)}s`);
}

// ---------- Display settings ----------

const deviceDarkQuery = window.matchMedia("(prefers-color-scheme: dark)");

function applyAppearance() {
  const { theme, textSize } = state.appearance;
  document.documentElement.dataset.theme = Logic.resolveTheme(theme, deviceDarkQuery.matches);
  document.documentElement.style.fontSize = `${textSize}%`;
  $("theme-select").value = theme;
  $("text-size-select").value = String(textSize);
}

function onAppearanceChange() {
  state.appearance = Logic.sanitizeAppearance({
    theme: $("theme-select").value,
    textSize: parseInt($("text-size-select").value, 10),
  });
  saveState();
  applyAppearance();
}

// ---------- Language ----------

// Fills in every piece of fixed text on the page, marked with data-i18n attributes in index.html.
function translatePage() {
  document.documentElement.lang = I18n.current();
  document.documentElement.dir = I18n.direction();
  document.title = t("app.title");
  for (const node of document.querySelectorAll("[data-i18n]")) node.textContent = t(node.dataset.i18n);
  for (const node of document.querySelectorAll("[data-i18n-placeholder]")) node.placeholder = t(node.dataset.i18nPlaceholder);
  for (const node of document.querySelectorAll("[data-i18n-aria]")) node.setAttribute("aria-label", t(node.dataset.i18nAria));
}

function renderMuscleOptions() {
  const select = $("muscle");
  const previous = select.value;
  select.replaceChildren(...Logic.MUSCLE_GROUPS.map((group) => option(group, muscleLabel(group))));
  if (previous) select.value = previous;
}

// Switches the language and redraws everything that contains text.
function applyLanguage() {
  translatePage();
  renderOfflineStatus();
  $("language-select").value = I18n.current();
  renderMuscleOptions();
  renderRestAdjustButtons();
  renderRestLabels();
  applyUnit();
  renderExerciseOptions();
  renderProgressionSettings();
  renderWeeklyGoalSetting();
  renderSuggestion();
  renderRoutinePicker();
  renderToday();
  renderRoutines();
  renderHistory();
  renderProgress();
  renderPlan();
  renderWeight();
  renderMeals();
  renderTodayScreen();
  renderTour();
}

function onLanguageChange() {
  I18n.setLanguage($("language-select").value);
  state.language = I18n.current();
  saveState();
  applyLanguage();
}

// ---------- Units ----------

function applyUnit() {
  $("weight-label").textContent = t("log.weight", { unit: state.unit });
  $("weight").placeholder = state.unit === "kg" ? "60" : "135";
  renderPlates();
  $("bodyweight").placeholder = t("progress.bodyweightPlaceholder", { unit: state.unit });
  for (const button of document.querySelectorAll(".unit-toggle button")) {
    button.setAttribute("aria-pressed", String(button.dataset.unit === state.unit));
  }
}

function setUnit(unit) {
  if (unit === state.unit) return;
  state.unit = unit;
  saveState();
  applyUnit();
  renderProgressionSettings();
  renderSuggestion();
  renderToday();
  renderHistory();
  renderProgress();
  renderPlan();
  renderWeight();
  showToast(t("toast.unit", { unit }));
}

// ---------- Setup ----------

// Shows a short notice while the device has no connection.
function updateOfflineNotice() {
  $("offline-banner").classList.toggle("hidden", navigator.onLine);
}

// Keeps a copy of the app's files on the device (see sw.js) so it opens with no connection. Skipped
// for the screen tests, and where the browser does not allow it (it needs https or localhost).
function registerOfflineSupport() {
  const isTestRun = new URLSearchParams(location.search).has("storage");
  if (!("serviceWorker" in navigator) || isTestRun) return;
  navigator.serviceWorker.register("sw.js").catch((error) => console.warn("Offline support is not available.", error));
}

// Says whether the app is saved on this device for use with no connection (see sw.js).
async function renderOfflineStatus() {
  const status = $("offline-status");
  status.textContent = t("offlineStatus.checking");
  const facts = { supported: "serviceWorker" in navigator, hasWorker: false, hasFiles: false };
  if (facts.supported) {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      facts.hasWorker = Boolean(registration && registration.active);
      const saved = await Promise.all(["index.html", "app.js"].map((file) => caches.match(new URL(file, location.href).href)));
      facts.hasFiles = saved.every(Boolean);
    } catch (error) {
      console.warn("Could not check offline use.", error);
    }
  }
  status.textContent = t(`offlineStatus.${Logic.offlineStatus(facts)}`);
}

// The gear in the header opens and closes the theme, text size and language settings.
function toggleDisplayPanel() {
  const open = $("display-panel").classList.toggle("hidden") === false;
  $("display-toggle").setAttribute("aria-expanded", String(open));
  if (open) {
    renderOfflineStatus();
    $("sample-remove").classList.toggle("hidden", !Logic.hasSampleData(state));
  }
}

// ---------- Getting-started walkthrough ----------

// The walkthrough's steps. A step with a `target` is shown on the real screen named by `tab`, with
// everything dimmed except that element; one without is a plain card. Texts are tour.<id>.title / .body.
const TOUR_STEPS = [
  { id: "welcome", tab: "log" },
  { id: "reps", tab: "log" },
  { id: "weight", tab: "log", target: "#log-form .row" },
  { id: "log", tab: "log", target: "#log-form button.primary" },
  { id: "routines", tab: "routines", target: '#routines-home .dash-card[data-panel="routine-form"]' },
  { id: "program", tab: "routines", target: '#routines-home .dash-card[data-panel="program"]' },
  { id: "tabs", tab: "log", target: ".tabbar" },
  { id: "diet", tab: "log", target: ".section-switch" },
  { id: "gear", tab: "log", target: "#display-toggle" },
];
let tourStep = 1;
// The element being pointed at, the screen to go back to when the walkthrough closes, and the timer that
// keeps the spotlight on its element while the page settles (tabs fade in, fonts load, the window resizes).
let tourTarget = null;
let tourReturn = null;
let tourTimer = null;

function renderTour() {
  const step = TOUR_STEPS[tourStep - 1];
  const last = tourStep === TOUR_STEPS.length;
  $("tour-step").textContent = t("tour.step", { current: tourStep, total: TOUR_STEPS.length });
  $("tour-title").textContent = t(`tour.${step.id}.title`);
  $("tour-body").textContent = t(`tour.${step.id}.body`);
  $("tour-next").textContent = t(last ? "tour.done" : "tour.next");
  $("tour-back").classList.toggle("hidden", tourStep === 1);
  $("tour-skip").classList.toggle("hidden", last);
  $("tour-terms").classList.toggle("hidden", !last);
  // The texts are redrawn with the rest of the page (a language change does that), but only an open
  // walkthrough takes you to its screen.
  if ($("tour").classList.contains("hidden")) return;
  showTab(step.tab);
  tourTarget = step.target ? document.querySelector(step.target) : null;
  // An element in the page is brought near the top, which leaves the bottom free for the card; one in a
  // fixed bar (the tabs along the bottom) stays where it is.
  if (tourTarget && getComputedStyle(tourTarget).position !== "fixed") {
    window.scrollBy(0, tourTarget.getBoundingClientRect().top - 24);
  }
  positionTourSpot();
}

// Puts the spotlight around the step's element, and the card on the side of it with more room. A step whose
// element is missing or not showing falls back to a plain card.
function positionTourSpot() {
  const tour = $("tour");
  if (tour.classList.contains("hidden")) return;
  const showing = tourTarget && tourTarget.getClientRects().length > 0;
  $("tour-spot").classList.toggle("hidden", !showing);
  tour.classList.toggle("spotlight", Boolean(showing));
  if (!showing) {
    tour.classList.remove("spot-top", "spot-bottom");
    document.querySelector(".tour-card").style.maxHeight = "";
    return;
  }
  const rect = tourTarget.getBoundingClientRect();
  const gap = 6;
  Object.assign($("tour-spot").style, {
    top: `${rect.top - gap}px`,
    left: `${rect.left - gap}px`,
    width: `${rect.width + 2 * gap}px`,
    height: `${rect.height + 2 * gap}px`,
  });
  const cardGoesBottom = rect.top < window.innerHeight - rect.bottom;
  tour.classList.toggle("spot-bottom", cardGoesBottom);
  tour.classList.toggle("spot-top", !cardGoesBottom);
  // The card is only as tall as the room on its side of the element (it scrolls inside if it must), so it
  // does not cover what it explains.
  const room = cardGoesBottom ? window.innerHeight - rect.bottom : rect.top;
  document.querySelector(".tour-card").style.maxHeight = `${Math.max(180, room - 32)}px`;
}

function openTour() {
  tourStep = 1;
  tourReturn = lastTabOf[state.section];
  // The settings panel would sit over the gear that the last step points at.
  if (!$("display-panel").classList.contains("hidden")) toggleDisplayPanel();
  $("tour").classList.remove("hidden");
  clearInterval(tourTimer);
  tourTimer = setInterval(positionTourSpot, 250);
  renderTour();
  $("tour-next").focus();
}

// Finishing and skipping both close it for good; the settings gear can bring it back.
function closeTour() {
  $("tour").classList.add("hidden");
  clearInterval(tourTimer);
  tourTarget = null;
  // Back to the screen the person was on before the walkthrough took them around.
  if (tourReturn) {
    showTab(tourReturn);
    window.scrollTo(0, 0);
    tourReturn = null;
  }
  if (!state.tourDone) {
    state.tourDone = true;
    saveState();
  }
}

function onTourNext() {
  if (tourStep === TOUR_STEPS.length) {
    closeTour();
    return;
  }
  tourStep += 1;
  renderTour();
}

function onTourBack() {
  tourStep -= 1;
  renderTour();
}

function onTourTerms() {
  closeTour();
  if ($("display-panel").classList.contains("hidden")) toggleDisplayPanel();
  $("glossary").open = true;
  $("glossary").scrollIntoView({ block: "center" });
}

// The tab bar is fixed to the bottom of the screen, so the page keeps clear space equal to its height.
function keepClearOfTabBar() {
  const tabbar = document.querySelector(".tabbar");
  const update = () => document.documentElement.style.setProperty("--tabbar-height", `${tabbar.offsetHeight}px`);
  // Updated on the next frame, so changing the height from inside the observer cannot loop back into it.
  new ResizeObserver(() => requestAnimationFrame(update)).observe(tabbar);
  update();
}

function init() {
  keepClearOfTabBar();
  applyAppearance();
  $("display-toggle").addEventListener("click", toggleDisplayPanel);
  $("tour-open").addEventListener("click", openTour);
  $("tour-next").addEventListener("click", onTourNext);
  $("tour-back").addEventListener("click", onTourBack);
  $("tour-skip").addEventListener("click", closeTour);
  $("tour-terms").addEventListener("click", onTourTerms);
  window.addEventListener("resize", positionTourSpot);
  $("tour").addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeTour();
  });
  $("theme-select").addEventListener("change", onAppearanceChange);
  $("text-size-select").addEventListener("change", onAppearanceChange);
  deviceDarkQuery.addEventListener("change", applyAppearance);
  $("language-select").replaceChildren(...I18n.available().map((language) => option(language.code, language.name)));
  $("language-select").addEventListener("change", onLanguageChange);
  $("date").value = today();

  $("log-form").addEventListener("submit", onLogSubmit);
  $("weight").addEventListener("input", renderPlates);
  $("exercise-note-text").addEventListener("change", onExerciseNoteChange);
  $("bar-select").addEventListener("change", onBarChange);
  $("barbell-check").addEventListener("change", renderPlates);
  $("workout-note").maxLength = Logic.NOTE_MAX_LENGTH;
  $("workout-note").addEventListener("change", onNoteChange);
  $("exercise").addEventListener("input", updateMuscleRow);
  $("date").addEventListener("change", () => {
    renderToday();
    renderSuggestion();
  });
  $("use-suggestion").addEventListener("click", onUseSuggestion);
  $("focus-start").addEventListener("click", startFocus);
  $("focus-exit").addEventListener("click", closeFocus);
  $("focus-summary-close").addEventListener("click", closeFocus);
  $("focus-share").addEventListener("click", onFocusShare);
  $("focus-done").addEventListener("click", onFocusDone);
  $("focus-prev").addEventListener("click", () => showFocusExercise(focus.index - 1));
  $("focus-next").addEventListener("click", onFocusNext);
  $("focus-finish").addEventListener("click", showFocusSummary);
  $("focus-swap").addEventListener("click", () => openFocusPicker("swap"));
  $("focus-search").addEventListener("input", renderFocusPicker);
  $("recap-prev").addEventListener("click", () => showRecapMonth(-1));
  $("recap-next").addEventListener("click", () => showRecapMonth(1));
  $("recap-share").addEventListener("click", onRecapShare);
  $("program-add").addEventListener("click", onProgramAdd);
  $("program-form").addEventListener("submit", onProgramSubmit);
  $("program-restart").addEventListener("click", onProgramRestart);
  $("program-stop").addEventListener("click", onProgramStop);
  $("focus-pick-cancel").addEventListener("click", onFocusPickCancel);
  $("focus-rest-skip").addEventListener("click", dismissRest);
  for (const button of document.querySelectorAll("#focus [data-step]")) button.addEventListener("click", onFocusStep);
  // The phone lets go of the screen lock when the app is hidden, so it is asked for again on return.
  document.addEventListener("visibilitychange", () => {
    if (focus && document.visibilityState === "visible") keepScreenOn(true);
  });
  $("measure-custom-form").addEventListener("submit", onCustomMeasureSubmit);
  for (const button of document.querySelectorAll(".section-switch button")) {
    button.addEventListener("click", () => showSection(button.dataset.section));
  }
  for (const id of ["plan-sex", "plan-age", "plan-feet", "plan-inches", "plan-height", "plan-activity", "plan-goal", "plan-pace"]) {
    $(id).addEventListener("change", onPlanChange);
  }
  $("diet-weight-form").addEventListener("submit", onDietWeightSubmit);
  $("meal-form").addEventListener("submit", onMealAddFood);
  $("meal-save").addEventListener("click", onMealSave);
  $("meal-copy-previous").addEventListener("click", onMealCopyPrevious);
  $("meal-calendar-prev").addEventListener("click", () => showMealCalendarMonth(-1));
  $("meal-calendar-next").addEventListener("click", () => showMealCalendarMonth(1));
  $("meal-calendar-today").addEventListener("click", () => selectMealDay(today()));
  $("water-minus").addEventListener("click", () => onWaterChange(-1));
  $("water-plus").addEventListener("click", () => onWaterChange(1));
  $("water-goal-form").addEventListener("submit", onWaterGoalSave);
  $("meal-open").addEventListener("click", onMealFormOpen);
  $("meal-cancel").addEventListener("click", onMealFormCancel);
  $("meal-food-cancel").addEventListener("click", onFoodEditCancel);
  $("carb-goal-form").addEventListener("submit", onCarbGoalSave);
  $("protein-goal-form").addEventListener("submit", onProteinGoalSave);
  for (const button of document.querySelectorAll("#tab-meals [data-days]")) button.addEventListener("click", onCarbRangeChange);
  for (const button of document.querySelectorAll("#tab-meals [data-nutrient]")) button.addEventListener("click", onChartNutrientChange);
  $("meal-food-name").addEventListener("input", onMealFoodNameInput);
  $("meal-food-amount").addEventListener("input", onMealFoodAmountInput);
  $("meal-date").addEventListener("change", renderMeals);
  $("backup-merge-go").addEventListener("click", onBackupMerge);
  $("backup-replace-go").addEventListener("click", onBackupReplace);
  $("backup-merge-cancel").addEventListener("click", closeBackupChoice);
  $("swap-select").addEventListener("change", onSwapChosen);
  $("swap-undo").addEventListener("click", onSwapUndo);
  $("rep-goal").addEventListener("change", onRepGoalChange);
  $("routine-form").addEventListener("submit", onRoutineSubmit);
  $("routine-add-exercise").addEventListener("click", addDraftExercise);
  $("routine-cancel").addEventListener("click", () => {
    resetRoutineForm();
    closePanel("routines");
  });
  $("routine-select").addEventListener("change", () => {
    renderToday();
    renderSuggestion();
  });
  $("weekly-goal").addEventListener("change", onWeeklyGoalChange);
  $("rest-seconds").addEventListener("change", onRestSecondsChange);
  $("rest-auto").addEventListener("change", onRestToggleChange);
  $("rest-sound").addEventListener("change", onRestToggleChange);
  $("rest-skip").addEventListener("click", dismissRest);
  $("rest-adjust-toggle").addEventListener("click", () => setRestAdjustOpen($("rest-adjust").classList.contains("hidden")));
  for (const button of document.querySelectorAll("#rest-adjust button")) {
    button.addEventListener("click", () => adjustRest(Number(button.dataset.delta)));
  }
  document.addEventListener("visibilitychange", updateRest);
  renderRestSettings();
  for (const card of document.querySelectorAll("#progress-home .dash-card")) card.addEventListener("click", () => showProgressPanel(card.dataset.panel));
  for (const card of document.querySelectorAll("#routines-home .dash-card[data-panel]")) card.addEventListener("click", () => onRoutinesCard(card.dataset.panel));
  for (const back of document.querySelectorAll(".panel-back")) back.addEventListener("click", () => closePanel(back.closest(".tab").id.replace("tab-", "")));
  $("bodyweight-form").addEventListener("submit", onBodyweightSubmit);
  $("strength-sex").addEventListener("change", onStrengthSexChange);
  $("measure-form").addEventListener("submit", onMeasurementSubmit);
  $("measure-name").addEventListener("change", renderMeasurementChart);
  $("progress-exercise").addEventListener("change", renderExerciseChart);
  $("progress-metric").addEventListener("change", renderExerciseChart);
  $("sample-load").addEventListener("click", onLoadSample);
  $("sample-remove").addEventListener("click", onRemoveSample);
  for (const card of document.querySelectorAll("#log-home .dash-card[data-panel]")) card.addEventListener("click", () => showPanel("log", card.dataset.panel));
  for (const card of document.querySelectorAll("#history-home .dash-card[data-panel]")) card.addEventListener("click", () => showPanel("history", card.dataset.panel));
  $("calendar-prev").addEventListener("click", () => showCalendarMonth(-1));
  $("calendar-next").addEventListener("click", () => showCalendarMonth(1));
  $("backup-download").addEventListener("click", onBackupDownload);
  $("backup-send").addEventListener("click", onBackupSend);
  $("backup-file").addEventListener("change", onBackupFileChosen);
  for (const button of document.querySelectorAll(".tabbar button")) {
    button.addEventListener("click", () => showTab(button.dataset.tab));
  }
  for (const button of document.querySelectorAll(".unit-toggle button")) {
    button.addEventListener("click", () => setUnit(button.dataset.unit));
  }
  makeDitherTexture();
  for (const slot of document.querySelectorAll(".ascii-slot")) slot.replaceChildren(asciiLifter());
  applyLanguage();
  // The app always opens on Today, whichever section was open last.
  showSection("today");
  renderProgram();
  preselectProgramRoutine();
  resumeFocus();
  window.addEventListener("online", updateOfflineNotice);
  window.addEventListener("offline", updateOfflineNotice);
  updateOfflineNotice();
  registerOfflineSupport();
  if (!state.tourDone) openTour();
  removeSplashLater();
}

// A little lifter drawn in text characters, pressing a barbell overhead: four frames of four lines each.
// The stylesheet shows one frame at a time and steps through them.
const ASCII_LIFTER = [
  ["         ", " o==O==o ", "   /|\\   ", "   / \\   "],
  ["         ", " o=====o ", "   \\O/   ", "   / \\   "],
  [" o=====o ", "  \\ O /  ", "    |    ", "   / \\   "],
  ["         ", " o=====o ", "   \\O/   ", "   / \\   "],
];

function asciiLifter() {
  const art = el("pre", "ascii");
  art.setAttribute("aria-hidden", "true");
  art.append(el("span", "ascii-frames", ASCII_LIFTER.flat().join("\n")));
  return art;
}

// Draws the dither pattern once (each dot 2 pixels square) and hands it to the stylesheet, which uses it
// as a mask so the dots take the theme's text colour. Nothing dithered shows until this has run.
function makeDitherTexture() {
  const width = 256, height = 128, dotSize = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * dotSize;
  canvas.height = height * dotSize;
  const context = canvas.getContext("2d");
  if (!context) return;
  const dots = Logic.ditherDots(width, height);
  for (let i = 0; i < dots.length; i += 1) {
    if (dots[i]) context.fillRect((i % width) * dotSize, Math.floor(i / width) * dotSize, dotSize, dotSize);
  }
  document.documentElement.style.setProperty("--dither", `url(${canvas.toDataURL()})`);
  document.documentElement.classList.add("has-dither");
}

// The opening screen fades out by itself; it only plays on the first open of a visit, and its box is
// taken out of the page afterwards.
function removeSplashLater() {
  const splash = $("splash");
  let seen = false;
  try {
    seen = sessionStorage.getItem("splashSeen") === "1";
    sessionStorage.setItem("splashSeen", "1");
  } catch {
    // Storage can be blocked; then the opening screen simply plays each time.
  }
  if (seen) splash.remove();
  else setTimeout(() => splash.remove(), 1400);
}

init();
