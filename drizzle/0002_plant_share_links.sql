CREATE TABLE `plant_share_links` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`token` varchar(64) NOT NULL,
	`label` varchar(150) NOT NULL,
	`expires_at` datetime(3),
	`created_by` bigint unsigned NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `plant_share_links_id` PRIMARY KEY(`id`),
	CONSTRAINT `plant_share_links_token_uq` UNIQUE(`token`)
);
--> statement-breakpoint
ALTER TABLE `plant_share_links` ADD CONSTRAINT `plant_share_links_created_by_employees_id_fk` FOREIGN KEY (`created_by`) REFERENCES `employees`(`id`) ON DELETE no action ON UPDATE no action;