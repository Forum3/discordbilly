import { elizaLogger } from "@elizaos/core";
import {
    Action,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    State,
} from "@elizaos/core";
import { pool } from "../db";
//import { getBetsTemplate } from "../getBetsTemplate";

interface BetItem {
    condition_id: string;
    outcome: string;
    price: number;
    amount: number;
    executed: boolean;
    date_created: Date;
}

export const getBets: Action = {
    name: "SPORTS_BETS",
    similes: [
        "BETS",
        "BETTING",
        "ODDS",
        "WAGERS",
        "PREDICTIONS",
        "LINES",
        "PLACED",
    ],
    description: "Fetch today's placed sports betting activity",
    validate: async () => true,
    handler: async (
        runtime: IAgentRuntime,
        message: Memory,
        state: State,
        _options: { [key: string]: unknown },
        callback: HandlerCallback
    ) => {
        elizaLogger.log(
            "getBets handler triggered with message:",
            message.content.text
        );
        try {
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

                callback({
                    text: isPastBettingTime
                        ? "I haven't placed any bets today. Please check back tomorrow!"
                        : "I haven't placed any bets yet today. I usually place my bets around 5:15pm EST.",
                    content: [],
                });
                return true;
            }

            const responseText = bets
                .map(
                    (bet) =>
                        `🎯 ${bet.outcome}
                            Amount: $${Number(bet.amount).toFixed(2)}

                            Time: ${new Date(
                                bet.date_created
                            ).toLocaleTimeString("en-US", {
                                timeZone: "America/New_York",
                            })} EST`
                )
                .join("\n\n");

            callback({
                text: `Here are my recent bets:\n\n${responseText}`,
                content: bets,
            });

            return true;
        } catch (error) {
            const err = error as Error;
            elizaLogger.error("Error fetching bets:", {
                name: err.name,
                message: err.message,
                stack: err.stack,
            });

            callback({
                text: "Error retrieving bets. Please try again later.",
                content: { error: err.message },
            });
            return false;
        }
    },
    examples: [],
} as Action;
