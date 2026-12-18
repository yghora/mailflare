import { isEmailAppOn } from "@/lib/apps/mail-app";
import { listCleanupFailures } from "@/lib/apps/registers";
import type { SetupCheckResult } from "@mailflare/plugin-sdk";
import { ne } from "drizzle-orm";
import { getDb } from "@/db";
import { createMailHost } from "@/lib/mail-connectors/host";
import { mailConnectors } from "@/plugins/generated-mail";
import { domains } from "@/db/schema";
import { getMigrationStatus } from "@/lib/migrations/service";
import { pluginContext } from "@/lib/plugins/context";
import { getPluginStates, isEnabledIn } from "@/lib/plugins/state";
import { catalog } from "@/lib/plugins/sync";
import { addressProblems, takenAddresses } from "@/lib/plugins/releases-utils";
import { buildPlugins } from "@/lib/plugins/host";
import { getSetupRequirementChecks } from "@/lib/setup/configuration";
import { pickConfiguredSystemSender, pickSystemSender } from "@/lib/email/system-mail";
import { defaultTranslator, type Translator } from "@/lib/i18n/utils";
import { timed } from "./checks-utils";
import type { CheckRow } from "./types";

const ok = (message: string): SetupCheckResult => ({ status: "ok", message });

/** The system's own entries in the setup checks register. Each is read only and time limited. */
async function systemChecks(env: CloudflareEnv, t: Translator): Promise<CheckRow[]> {
	const rows: CheckRow[] = [];
	const add = (id: string, title: string, owner: string, run: () => Promise<SetupCheckResult>) => rows.push({ id, title, owner, result: null, run });

	// What the first-run page checks: the database, storage and credentials the runtime needs.
	for (const check of getSetupRequirementChecks(env)) {
		add(`setup:${check.key}`, check.key, "system", async () => (check.configured ? ok(t("system.check.configured")) : { status: "missing", message: check.message, fix: check.message }));
	}
	add("migrations", t("system.check.migrationsTitle"), "system", async () => {
		const status = await getMigrationStatus(env.DB);
		if (status.pending.length) return { status: "warning", message: t("system.check.migrationsWaiting", { count: status.pending.length }), fix: t("system.check.migrationsFix") };
		return ok(t("system.check.migrationsUpToDate"));
	});
	add("system-mail", t("system.check.systemMailTitle"), "system", async () => {
		if (await pickConfiguredSystemSender(env)) return ok(t("system.check.systemMailOk"));
		if (await pickSystemSender(env)) {
			return { status: "warning", message: t("system.check.systemMailGuessed"), fix: t("system.check.systemMailGuessedFix") };
		}
		const emailOff = !(await isEmailAppOn(env));
		return { status: "missing", message: emailOff ? t("system.check.systemMailOff") : t("system.check.systemMailNone"), fix: emailOff ? t("system.check.systemMailOffFix") : t("system.check.systemMailNoneFix") };
	});
	add("account-cleanup", t("system.check.cleanupTitle"), "system", async () => {
		const failures = await listCleanupFailures(env);
		if (!failures.length) return ok(t("system.check.cleanupOk"));
		const first = failures[0];
		return { status: "warning", message: t("system.check.cleanupFailed", { count: failures.length, owner: first.owner, entry: first.entry, event: first.event, message: first.message }), fix: t("system.check.cleanupFix") };
	});
	add("app-addresses", t("system.check.appAddressesTitle"), "system", async () => {
		// Apps in the build passed this check when it was built; this reports the ones waiting to be installed.
		const taken = takenAddresses(catalog);
		const built = new Set(catalog.included);
		const clashes = catalog.available.filter((plugin) => plugin.app && !built.has(plugin.id)).flatMap((plugin) => addressProblems(plugin, taken).map((problem) => `${plugin.name}: ${problem}`));
		if (!clashes.length) return ok(t("system.check.appAddressesOk"));
		return { status: "warning", message: t("system.check.appAddressesClash", { count: clashes.length, clashes: clashes.join("; ") }), fix: t("system.check.appAddressesFix") };
	});
	add("email-domain-sends", t("system.check.domainSendsTitle"), "app-email", async () => {
		const sending = await getDb(env).select({ id: domains.id }).from(domains).where(ne(domains.sendingProvider, "none")).limit(1);
		return sending.length ? ok(t("system.check.domainSendsOk")) : { status: "warning", message: t("system.check.domainSendsNone"), fix: t("system.check.domainSendsFix") };
	});
	return rows;
}

/** The system's entries plus every enabled plugin's. Each result is filled in by `runChecks`. */
export async function collectChecks(env: CloudflareEnv, t: Translator = defaultTranslator): Promise<CheckRow[]> {
	const states = await getPluginStates(env);
	const rows = await systemChecks(env, t);
	for (const plugin of buildPlugins()) {
		// Off because of its settings: its checks are what says why.
		if (!isEnabledIn(states, plugin.id) && !states.get(plugin.id)?.blocked) continue;
		for (const check of plugin.registers?.["setup.checks"] ?? []) {
			rows.push({ id: `${plugin.id}:${check.id}`, title: check.title, owner: plugin.id, result: null, run: async () => check.run(pluginContext(env, plugin)) });
		}
	}
	addConnectorChecks(env, rows, states, t);
	return rows;
}

/**
 * Whether each mail provider in the build can be configured, from variables or saved keys. One with its own check
 * that already fails has said it.
 */
function addConnectorChecks(env: CloudflareEnv, rows: CheckRow[], states: Awaited<ReturnType<typeof getPluginStates>>, t: Translator): void {
	for (const connector of mailConnectors) {
		const owner = `email-${connector.provider}`;
		if (!isEnabledIn(states, owner)) continue;
		const own = rows.filter((row) => row.owner === owner);
		rows.push({
			id: `${owner}:configure`,
			title: t("system.check.providerSettingsTitle"),
			owner,
			result: null,
			run: async () => {
				for (const row of own) if ((await timed(row.run)).status !== "ok") return ok(t("system.check.seeAbove"));
				try {
					await connector.configure(createMailHost(env, connector));
					return ok(t("system.check.configured"));
				} catch (error) {
					const partly = connector.env.some((name) => !!(env as unknown as Record<string, unknown>)[name]);
					return { status: partly ? "invalid" : "missing", message: error instanceof Error ? error.message : t("system.check.notConfigured") };
				}
			},
		});
	}
}

/** Runs every check once, each with its own time limit; a throwing or slow check says so instead of stopping the rest. */
export async function runChecks(rows: CheckRow[]): Promise<CheckRow[]> {
	return Promise.all(rows.map(async (row) => ({ ...row, result: await timed(row.run) })));
}
