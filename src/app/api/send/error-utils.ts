export function getSendErrorStatus(message: string): number {
	if (
		message.startsWith("Outbound hourly email limit reached") ||
		message.startsWith("Daily recipient limit reached") ||
		message.startsWith("You can have at most ")
	) {
		return 429;
	}
	if (message === "Mailbox is required") return 400;
	if (
		message.startsWith("Attachments exceed") ||
		message.startsWith("Subject exceeds") ||
		message.startsWith("Headers exceed") ||
		message.startsWith("Message exceeds Cloudflare") ||
		message.startsWith("A message can include at most") ||
		message.startsWith("A message can have at most") ||
		message.startsWith("Scheduled time cannot be more than")
	) {
		return 400;
	}
	if (
		message === "Mailbox not found" ||
		message === "Sender account not found" ||
		message === "You do not have permission to send from this mailbox" ||
		message === "Sender address does not match the selected mailbox"
	) {
		return 403;
	}
	return 500;
}
