import { expect, it } from "vitest";
import { demoMessageApi } from "./messageDrawDemo";
import { sampleContentCode, sampleInvitation } from "./messageDrawFixtures";

it("keeps demo submissions in fixture state and permits a new message after reset", async () => {
  expect(await demoMessageApi.verify(sampleContentCode, sampleInvitation)).toMatchObject({ submitted: false });
  const submission = await demoMessageApi.submit(sampleContentCode, sampleInvitation, "체험");
  expect(submission).toMatchObject({ submitted: true, canRewrite: true, messageId: expect.any(Number) });
  if (!submission.submitted) throw new Error("Demo submission missing");
  await expect(demoMessageApi.submit(sampleContentCode, sampleInvitation, "중복")).rejects.toThrow();
  expect(await demoMessageApi.reset(sampleContentCode, sampleInvitation, submission.messageId)).toMatchObject({ submitted: false });
});

it("retains the scheduled and closed fixture states", async () => {
  expect(await demoMessageApi.detail("message-scheduled")).toMatchObject({ submissionStatus: "SCHEDULED" });
  expect(await demoMessageApi.detail("message-closed")).toMatchObject({ submissionStatus: "CLOSED" });
  await expect(demoMessageApi.verify(sampleContentCode, "EXPIRED")).rejects.toThrow("만료된");
  await expect(demoMessageApi.detail("message-local-123")).rejects.toThrow();
});
