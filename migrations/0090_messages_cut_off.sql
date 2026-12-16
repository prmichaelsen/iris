-- 0090: messages.cut_off for iris-live-webrtc unit 1
-- (design.iris-live-webrtc~dd89c0cf, "Unit 1 decision").
--
-- 1 = the learner interrupted this Iris reply; content holds only the
-- part ElevenLabs reports as spoken. loadHistory appends a note so the
-- next Claude turn knows the rest was not heard. Only live-webrtc turns
-- (weblab iris-live-webrtc T1) ever set it; every other row stays 0.

ALTER TABLE messages ADD COLUMN cut_off INTEGER NOT NULL DEFAULT 0;
