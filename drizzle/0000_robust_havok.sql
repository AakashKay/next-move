CREATE TABLE `imported_games` (
	`handle` text NOT NULL,
	`id` text NOT NULL,
	`played` integer NOT NULL,
	`data` text NOT NULL,
	PRIMARY KEY(`handle`, `id`)
);
--> statement-breakpoint
CREATE INDEX `games_by_date` ON `imported_games` (`handle`,`played`);--> statement-breakpoint
CREATE TABLE `journal` (
	`owner` text NOT NULL,
	`kind` text NOT NULL,
	`id` text NOT NULL,
	`data` text NOT NULL,
	PRIMARY KEY(`owner`, `kind`, `id`)
);
--> statement-breakpoint
CREATE TABLE `sync_history` (
	`handle` text PRIMARY KEY NOT NULL,
	`synced` integer NOT NULL
);
