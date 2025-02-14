import {
    Provider,
    IAgentRuntime,
    Memory,
    State,
    elizaLogger,
} from "@elizaos/core";
import { pool } from "../db";

interface BetItem {
    condition_id: string;
    outcome: string;
    price: number;
    amount: number;
    date_created: Date;
}

export const betProvider: Provider = {
    get: async (
        runtime: IAgentRuntime,
        message: Memory,
        _state?: State
    ): Promise<string> => {
        try {
            const text = message.content.text.toLowerCase().trim();
            const hasBettingIntent = [
                "bet",
                "odds",
                "wager",
                "prediction",
                "placed",
                "today",
                "yesterday",
                "win",
                "lost",
                "profit",
                "performance",
                "record",
                "history",
                "results",
                "how were",
                "how did",
                "do",
                "perform",
                "last night",
                "last night's",
                "last nights",
                "yesterday's",
                "yesterdays",
            ].some((word) => text.includes(word));

            if (!hasBettingIntent) {
                return "";
            }

            const query = `
                SELECT condition_id, outcome, price, amount, date_created
                FROM dailybetdata
                WHERE executed = true
                AND date_created::date >= CURRENT_DATE - INTERVAL '1 day'
                ORDER BY date_created DESC
                LIMIT 10
            `;

            elizaLogger.debug("Executing query:", query);
            const result = await pool.query(query);
            const bets: BetItem[] = result.rows;
            elizaLogger.debug("Query results:", bets);

            if (bets.length === 0) {
                const now = new Date();
                const estTime = new Date(
                    now.toLocaleString("en-US", {
                        timeZone: "America/New_York",
                    })
                );
                const isPastBettingTime =
                    estTime.getHours() >= 17 && estTime.getMinutes() >= 15;

                return isPastBettingTime
                    ? "I haven't placed any bets today. Please check back tomorrow!"
                    : "I haven't placed any bets yet today. I usually place my bets around 5:15pm EST.";
            }

            const responseText = bets
                .map(
                    (bet) => `🎯 ${bet.outcome}
                Amount: $${Number(bet.amount).toFixed(2)}
                Odds: ${bet.price > 0 ? "+" : ""}${bet.price}
                Time: ${new Date(bet.date_created).toLocaleTimeString("en-US", { timeZone: "America/New_York" })} EST`
                )
                .join("\n\n");

            return `Here are my recent bets:\n\n${responseText}`;
        } catch (error) {
            elizaLogger.error("Error in bets provider:", error);
            return "Unable to fetch betting history right now.";
        }
    },
};
