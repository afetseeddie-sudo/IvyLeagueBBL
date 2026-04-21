// This file handles all communication with the Anthropic Claude AI.
// The app uses Claude for two things:
//   1. Suggesting exercises when a user describes their gym equipment
//   2. Giving a "progressive overload" tip based on last session's lifts
//
// ⚠️  IMPORTANT NOTE FOR LATER:
//   The API key is stored directly in the app for now so you can test.
//   Before releasing the app publicly, you should move this to a backend
//   server so the key is not visible in the app. For personal use this is fine.
//
// HOW TO FILL THIS IN:
//   1. Go to https://console.anthropic.com
//   2. Click "API Keys" and create a new key
//   3. Paste it below as ANTHROPIC_API_KEY

// ─── API KEY ──────────────────────────────────────────────────────────────────
// Read from .env.local (local dev) or EAS environment secrets (production build).
// Never hardcode the real key here — it will be caught by GitHub secret scanning.
// To set up:
//   Local: add EXPO_PUBLIC_ANTHROPIC_API_KEY=sk-ant-... to .env.local
//   EAS:   run: eas secret:create --scope project --name EXPO_PUBLIC_ANTHROPIC_API_KEY
const ANTHROPIC_API_KEY = process.env.EXPO_PUBLIC_ANTHROPIC_API_KEY ?? 'REPLACE_WITH_YOUR_KEY';
// ─────────────────────────────────────────────────────────────────────────────

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-20250514';  // The Claude model we're using

// ─── INTERNAL HELPER ─────────────────────────────────────────────────────────

// This is the raw function that sends a message to Claude and returns the reply.
// The two exported functions below use this internally.
async function callClaude(userMessage: string): Promise<string> {
  const response = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 512,
      messages: [
        { role: 'user', content: userMessage },
      ],
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Claude API error ${response.status}: ${err}`);
  }

  const data = await response.json();
  // Claude's response is nested inside data.content[0].text
  return data.content[0].text as string;
}

// ─── EXPORTED FUNCTIONS ───────────────────────────────────────────────────────

/**
 * Asks Claude to suggest 5 exercises for a given muscle group
 * based on the equipment the user described.
 *
 * Returns an array like: ["Barbell Curl", "Hammer Curl", ...]
 * Returns an empty array if something goes wrong.
 */
export async function getExerciseSuggestions(
  equipment: string,
  muscleGroup: string
): Promise<string[]> {
  const prompt = `You are a personal trainer helping a gym user build their workout.

The user has this equipment available: "${equipment}"

Suggest exactly 5 great exercises for the muscle group: ${muscleGroup}

Rules:
- Only suggest exercises possible with the equipment listed
- Keep exercise names short and clear (e.g. "Barbell Curl" not "Standing EZ-Bar Bicep Curl")
- Reply with ONLY a JSON array of 5 exercise name strings, nothing else
- Example format: ["Exercise 1", "Exercise 2", "Exercise 3", "Exercise 4", "Exercise 5"]`;

  try {
    const response = await callClaude(prompt);
    // Find the JSON array in the response and parse it
    const match = response.match(/\[[\s\S]*\]/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]);
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];  // Return empty list if anything goes wrong
  }
}

/**
 * Generates a short motivational progressive overload tip.
 * E.g. "Ready to level up? Try 50 lbs today — you've got this!"
 *
 * Returns a fallback string if the API call fails.
 */
export async function getProgressiveSuggestion(
  exerciseName: string,
  lastWeight: number,
  lastReps: number
): Promise<string> {
  const prompt = `A gym user last did ${exerciseName}: ${lastWeight} lbs × ${lastReps} reps.

Write one short, encouraging suggestion for their next session.
- Suggest either slightly more weight (typically +5 lbs) or +1-2 more reps
- Be specific with numbers
- Keep it under 12 words
- Sound friendly and motivating, not robotic
- Example: "Ready to level up? Try 50 lbs today!"`;

  try {
    const response = await callClaude(prompt);
    return response.trim().replace(/^["']|["']$/g, '');  // Remove surrounding quotes
  } catch {
    return `Ready to push it? Try going a little heavier today!`;
  }
}

// ─── EXERCISE SEARCH AI FUNCTION ─────────────────────────────────────────────

/**
 * The shape of one AI-generated exercise suggestion returned by the search.
 */
export interface AISearchResult {
  name: string;
  muscleGroup: string;   // One of: Chest, Back, Legs, Arms, Shoulders, Core
  subTarget: string;
  equipment: string;     // Free-text description (e.g. "barbell, bench")
  reason: string;        // One sentence: why it matches the user's search
}

/**
 * Called when a user's search query returns zero library results.
 * Asks Claude to suggest 2-3 exercises that fit the query intent.
 *
 * Returns an empty array on failure.
 */
export async function getAISearchSuggestions(query: string): Promise<AISearchResult[]> {
  const prompt = `A gym user is searching for exercises with this query: "${query}"

Suggest 2-3 exercises that match their intent or description.

Reply ONLY with a valid JSON array — no explanation, no markdown:
[
  {
    "name": "Exercise Name",
    "muscleGroup": "Chest",
    "subTarget": "Upper chest",
    "equipment": "barbell, bench",
    "reason": "One short sentence explaining why this matches"
  }
]

Rules:
- muscleGroup must be exactly one of: Chest, Back, Legs, Arms, Shoulders, Core
- Keep exercise names short and clear (e.g. "Incline Press" not "Incline Barbell Bench Press")
- Keep reasons under 12 words
- If the query mentions an injury or limitation, suggest low-impact alternatives`;

  try {
    const response = await callClaude(prompt);
    const match = response.match(/\[[\s\S]*\]/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]);
    return Array.isArray(parsed) ? parsed.slice(0, 3) : [];
  } catch {
    return [];
  }
}

// ─── SCHEDULE BUILDER AI FUNCTIONS ───────────────────────────────────────────

/**
 * Asks Claude to design a balanced weekly split across the chosen lifting days.
 *
 * Returns a map of day → array of {name, muscleGroup} exercise objects.
 * Returns an empty object if the call fails.
 */
/**
 * Describes one day's worth of scheduled exercises in the AI split.
 */
export interface AISplitDay {
  focusLabel: string;  // e.g. "Push Day", "Pull Day", "Legs"
  exercises: Array<{ name: string; muscleGroup: string }>;
}

/**
 * Asks Claude to design a balanced weekly split across the chosen lifting days.
 *
 * Returns a map of day → { focusLabel, exercises[] }.
 * Returns an empty object if the call fails.
 *
 * The split avoids placing overlapping muscle groups on back-to-back days
 * (e.g. Chest + Shoulders two days in a row).
 */
export async function getSmartScheduleSplit(
  days: string[],
  equipment: string
): Promise<Record<string, AISplitDay>> {
  const prompt = `You are a personal trainer designing a balanced ${days.length}-day lifting split.

Training days (use these exact JSON keys): ${days.join(', ')}
Available equipment: ${equipment}

Design an intelligent Push/Pull/Legs or Upper/Lower split for ${days.length} days.

Critical rules:
- NEVER put chest and shoulders on back-to-back days (they heavily overlap)
- NEVER train the same muscle group on consecutive days
- Use the provided day labels as keys EXACTLY as given (e.g. "Mon", "Tue")
- Give each day a short focus label: "Push Day", "Pull Day", "Legs", "Upper Body", "Arms + Core" etc.
- Assign exactly 6 exercises per day covering all sub-targets for that day's muscle groups
- Include one heavy compound per day (Squat, Deadlift, Bench Press, Barbell Row, Overhead Press)
- Keep exercise names short: "Bench Press" not "Flat Barbell Bench Press"
- Cover all 6 muscle groups (Chest, Back, Legs, Arms, Shoulders, Core) across the full week

Reply with ONLY a valid JSON object — no explanation, no markdown:
{
  "Mon": {
    "focusLabel": "Push Day",
    "exercises": [{"name": "Bench Press", "muscleGroup": "Chest"}, ...]
  },
  "Tue": {
    "focusLabel": "Pull Day",
    "exercises": [{"name": "Deadlift", "muscleGroup": "Back"}, ...]
  }
}

muscleGroup must be exactly one of: Chest, Back, Legs, Arms, Shoulders, Core`;

  try {
    const response = await callClaude(prompt);
    const match = response.match(/\{[\s\S]*\}/);
    if (!match) return {};
    return JSON.parse(match[0]);
  } catch {
    return {};
  }
}

/**
 * Watches the user's exercise list and returns one smart coaching tip, or null.
 *
 * Tips warn about: heavy compounds placed at the end, too many same sub-targets,
 * missing antagonist muscles, missing key muscle groups for the day type.
 *
 * Returns null if the workout looks balanced or if the call fails.
 */
export async function getSmartBuildingTip(
  exercises: Array<{ name: string; muscleGroup: string; subTarget?: string }>,
  dayName: string
): Promise<string | null> {
  if (exercises.length < 2) return null;

  const list = exercises
    .map((e, i) => `${i + 1}. ${e.name} (${e.muscleGroup}${e.subTarget ? ` — ${e.subTarget}` : ''})`)
    .join('\n');

  const prompt = `You are a smart fitness coach reviewing a workout plan for ${dayName}.

Current exercises (in order):
${list}

Check for ONE real issue (highest priority first):
1. A heavy barbell compound (Squat, Deadlift, Bench Press, Barbell Row) placed after the 2nd position
2. Three or more exercises targeting the exact same sub-target
3. All pushing movements with no pulling, or all pulling with no pushing
4. A push day with no shoulder exercise

If you find a real issue: reply with ONE actionable tip under 15 words. Be specific. No fluff.
If everything looks balanced: reply with exactly the word: none

Good tip examples:
- "Move Squat to position 1 — it's your heaviest compound"
- "3 exercises hit Upper chest — swap one for Lower chest"
- "Push day with no shoulder work — add a lateral raise"`;

  try {
    const response = await callClaude(prompt);
    const trimmed = response.trim();
    if (!trimmed || trimmed.toLowerCase() === 'none') return null;
    return trimmed.replace(/^["']|["']$/g, '');
  } catch {
    return null;
  }
}

// ─── EXERCISE DETAIL AI FUNCTION ─────────────────────────────────────────────

/**
 * The full AI-generated detail content for one exercise.
 * Cached in Supabase so Claude is only called once per exercise name.
 */
export interface ExerciseDetailContent {
  whatItDoes: string;
  howToSteps: string[];
  proTips: string[];
  primaryMuscles: string;
  secondaryMuscles: string;
  goodPairsWith: string[];
}

/**
 * Asks Claude to generate a full breakdown for any exercise.
 * Returns null if the call fails.
 */
export async function getFullExerciseDetail(
  name: string,
  muscleGroup: string,
  subTarget?: string
): Promise<ExerciseDetailContent | null> {
  const target = subTarget ? ` (targeting ${subTarget})` : '';
  const prompt = `You are a personal trainer writing detailed exercise content for: ${name}${target} — a ${muscleGroup} exercise.

Reply with ONLY a valid JSON object — no explanation, no markdown:
{
  "whatItDoes": "2-3 sentence paragraph explaining what the exercise does, how it works mechanically, and why it's effective",
  "howToSteps": ["Step 1: ...", "Step 2: ...", "Step 3: ...", "Step 4: ...", "Step 5: ..."],
  "proTips": ["Tip 1...", "Tip 2...", "Tip 3..."],
  "primaryMuscles": "comma-separated list of primary muscles under direct load",
  "secondaryMuscles": "comma-separated list of stabiliser and synergist muscles",
  "goodPairsWith": ["Exercise 1", "Exercise 2", "Exercise 3", "Exercise 4"]
}

Rules:
- howToSteps: 4-6 steps, each starting with a verb, clear and actionable
- proTips: 2-3 practical tips not covered in the steps (cues, breathing, common mistakes)
- goodPairsWith: 3-4 exercises that complement this one (different sub-targets or antagonist muscles)
- Keep all text concise and coach-like`;

  try {
    const response = await callClaude(prompt);
    const match = response.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    return {
      whatItDoes:       parsed.whatItDoes ?? '',
      howToSteps:       Array.isArray(parsed.howToSteps)    ? parsed.howToSteps           : [],
      proTips:          Array.isArray(parsed.proTips)       ? parsed.proTips               : [],
      primaryMuscles:   parsed.primaryMuscles   ?? '',
      secondaryMuscles: parsed.secondaryMuscles ?? '',
      goodPairsWith:    Array.isArray(parsed.goodPairsWith) ? parsed.goodPairsWith.slice(0, 4) : [],
    };
  } catch {
    return null;
  }
}

/**
 * Generates a natural, coach-like explanation of a muscle coverage gap.
 * For Arms it is hierarchy-aware: it analyses which bicep/tricep/forearm
 * sections are present and tailors the tip to the actual imbalance.
 *
 * Returns a fallback sentence if the call fails.
 */
export async function getCoverageGapText(
  muscleGroup: string,
  missingSubTarget: string,
  currentExercises: string[]
): Promise<string> {
  const exList = currentExercises.length > 0 ? currentExercises.join(', ') : 'nothing yet';

  // Arms-specific coaching based on which section is missing
  if (muscleGroup === 'Arms') {
    const hasBiceps   = currentExercises.some(e => e.toLowerCase().includes('curl') || e.toLowerCase().includes('preacher') || e.toLowerCase().includes('hammer'));
    const hasTriceps  = currentExercises.some(e => e.toLowerCase().includes('press') || e.toLowerCase().includes('push') || e.toLowerCase().includes('extension') || e.toLowerCase().includes('dip') || e.toLowerCase().includes('skull'));
    const hasForearms = currentExercises.some(e => e.toLowerCase().includes('wrist') || e.toLowerCase().includes('carry') || e.toLowerCase().includes('hang') || e.toLowerCase().includes('pinch'));
    const hasGeneral  = currentExercises.some(e => e.toLowerCase().includes('chin') || e.toLowerCase().includes('pull-up'));

    const section = missingSubTarget.startsWith('Biceps')   ? 'Biceps'
                  : missingSubTarget.startsWith('Triceps')  ? 'Triceps'
                  : missingSubTarget.startsWith('Forearms') ? 'Forearms'
                  : 'General';

    const prompt = `You are a knowledgeable fitness coach. A user is building their Arms day.

Current exercises: ${exList}
Gap detected: no ${missingSubTarget} exercise.
Has bicep work: ${hasBiceps}. Has tricep work: ${hasTriceps}. Has forearm work: ${hasForearms}. Has general arm work: ${hasGeneral}.

${section === 'Triceps' && hasBiceps && !hasTriceps
  ? 'They have bicep exercises but no tricep work — explain why balanced arm development needs both.'
  : section === 'Biceps' && hasTriceps && !hasBiceps
  ? 'They have tricep exercises but no bicep work — explain the imbalance risk.'
  : section === 'Forearms' && (hasBiceps || hasTriceps) && !hasForearms
  ? 'They have upper arm work but no forearms — explain why forearms are often overlooked but critical for grip.'
  : section === 'General' && !hasGeneral && !hasBiceps && !hasTriceps
  ? 'They have no arm exercises at all — encourage adding compound arm movements first.'
  : `They are missing ${missingSubTarget} specifically — explain why this sub-target matters for complete arm development.`}

Write ONE friendly coaching message under 20 words. No exercise names. Be specific and warm.`;

    try {
      const response = await callClaude(prompt);
      return response.trim().replace(/^["']|["']$/g, '');
    } catch {
      if (section === 'Triceps' && hasBiceps)
        return `Biceps only so far — adding tricep work is essential for balanced arm growth.`;
      if (section === 'Biceps' && hasTriceps)
        return `Triceps covered but no bicep work yet — arms need both sides trained equally.`;
      if (section === 'Forearms')
        return `No forearm work yet — they're often skipped but critical for grip strength.`;
      return `No ${missingSubTarget} work yet — adding one keeps your arm training complete.`;
    }
  }

  const prompt = `A gym user is building their ${muscleGroup} day and has added: ${exList}.

They have no exercise targeting: ${missingSubTarget}.

Write ONE short, friendly message (under 20 words) pointing out this gap and why it matters for a balanced ${muscleGroup} workout.
Sound like a knowledgeable coach — specific, warm, not robotic. Do NOT list exercise names.`;

  try {
    const response = await callClaude(prompt);
    return response.trim().replace(/^["']|["']$/g, '');
  } catch {
    return `No ${missingSubTarget} work yet — adding one keeps your ${muscleGroup} training balanced.`;
  }
}
