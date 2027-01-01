// src/scripts/test.dev21.ts
// Make sure backend is running on port 5000, then run:
// npx tsx src/scripts/test.dev21.ts

import axios from "axios";

const API = "http://localhost:5000/api";
const TEST_INTERVIEW_ID = `int-autotest-${Date.now()}`;

const p1 = { "x-mock-user-id": "panelist-1", "x-mock-user-role": "INTERVIEWER", "x-mock-user-name": "Kasun Perera" };
const p2 = { "x-mock-user-id": "panelist-2", "x-mock-user-role": "INTERVIEWER", "x-mock-user-name": "Dilani Fernando" };

function assert(condition: boolean, label: string) {
  if (!condition) {
    console.error(`FAIL: ${label}`);
    process.exit(1);
  }
  console.log(`PASS: ${label}`);
}

async function runTests() {
  console.log(`\nRunning DEV-21 Automated Integration Tests (Interview: ${TEST_INTERVIEW_ID})...\n`);

  // 1. AI Question Generation (or Static Fallback)
  const qRes = await axios.post(`${API}/interviews/${TEST_INTERVIEW_ID}/questions/regenerate`, { questionCount: 4 }, { headers: p1 });
  assert(qRes.status === 200 && qRes.data.questions.length > 0, "1. Question generation / fallback returns questions");

  // 2. Rating Scale Validation (Rejects rating > 5)
  const badRes = await axios
    .post(
      `${API}/interviews/${TEST_INTERVIEW_ID}/scorecards`,
      { competencyRatings: [{ competency: "Technical", rating: 9, justification: "Too high score" }] },
      { headers: p1, validateStatus: () => true }
    );
  assert(badRes.status === 400, "2. Rejects out-of-range rating (scale 1-5 enforced)");

  // 3. Peer Feedback Privacy Block BEFORE submission
  const privacyBefore = await axios.get(`${API}/interviews/${TEST_INTERVIEW_ID}/feedback-summary`, {
    headers: p1,
    validateStatus: () => true,
  });
  assert(privacyBefore.status === 403 && privacyBefore.data.canViewPeerFeedback === false, "3. Blocks peer feedback before panelist submits (403)");

  // 4. Create Draft + Submit & Lock
  const createRes = await axios.post(
    `${API}/interviews/${TEST_INTERVIEW_ID}/scorecards`,
    {
      competencyRatings: [
        { competency: "Technical Proficiency", rating: 4, justification: "Strong Node and React knowledge." },
        { competency: "Communication", rating: 5, justification: "Very clear explanations." },
      ],
      recommendation: "STRONG_HIRE",
      finalComments: "Great fit for the team.",
    },
    { headers: p1 }
  );
  assert(createRes.status === 201 && createRes.data.data.overallScore === 4.5, "4. Draft scorecard created with exact average score (4.5)");
  const scId = createRes.data.data.id;

  const submitRes = await axios.post(`${API}/scorecards/${scId}/submit`, {}, { headers: p1 });
  assert(submitRes.status === 200 && submitRes.data.data.isLocked === true, "5. Scorecard permanently locked upon submission");

  // 5. Block edits after lock
  const editLocked = await axios.patch(
    `${API}/scorecards/${scId}`,
    { finalComments: "Trying to tamper after lock" },
    { headers: p1, validateStatus: () => true }
  );
  assert(editLocked.status === 403, "6. Locked scorecard blocks PATCH edits (403)");

  // 6. Peer Feedback unlocked for Panelist 1, still locked for Panelist 2
  const p1Summary = await axios.get(`${API}/interviews/${TEST_INTERVIEW_ID}/feedback-summary`, { headers: p1 });
  assert(p1Summary.status === 200 && p1Summary.data.aggregatedOverallScore === 4.5, "7. Panelist 1 unlocks consolidated feedback summary");

  const p2Summary = await axios.get(`${API}/interviews/${TEST_INTERVIEW_ID}/feedback-summary`, {
    headers: p2,
    validateStatus: () => true,
  });
  assert(p2Summary.status === 403, "8. Panelist 2 still blocked until they submit their own scorecard (403)");

  console.log("\nALL 8 DEV-21 INTEGRATION TESTS PASSED!\n");
}

runTests().catch((err) => {
  console.error("Test runner error:", err.message);
  process.exit(1);
});