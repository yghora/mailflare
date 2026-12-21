ALTER TABLE `ai_usage` ADD `user_id` text;
CREATE INDEX IF NOT EXISTS `ai_usage_user_created_idx` ON `ai_usage` (`user_id`, `created_at`);
