-- #303: admin session revocation. `session_version` is embedded in each admin
-- JWT at login; a password reset (or forced logout) increments this column so
-- every previously-issued token is rejected on its next API call. Additive and
-- defaulted, so existing rows and in-flight tokens are unaffected on deploy.
ALTER TABLE `admin_users`
  ADD COLUMN `session_version` INTEGER NOT NULL DEFAULT 0 AFTER `password_hash`;
