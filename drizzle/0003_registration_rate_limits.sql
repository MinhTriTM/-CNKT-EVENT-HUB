CREATE TABLE IF NOT EXISTS `registration_rate_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `registration_rate_limits_expires_at_idx` ON `registration_rate_limits` (`expires_at`);
