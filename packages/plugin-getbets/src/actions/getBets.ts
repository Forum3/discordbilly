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
    redemption_status: string;
    profit?: number;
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
        "RESULTS",
        "PERFORMANCE",
        "WIN",
        "LOST",
        "PROFIT",
        "YESTERDAY",
        "HISTORY",
        "RECORD",
        "HOW WERE",
        "HOW DID",
        "YESTERDAY'S",
        "YESTERDAYS",
        "DO",
        "PERFORM",
    ],
    description:
        "Fetch yesterday's redeemed sports betting activity and total profit/loss",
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
                SELECT
                    condition_id,
                    outcome,
                    price,
                    amount,
                    date_created,
                    redemption_status,
                    CASE
                        WHEN redemption_status= true AND price > 0 THEN amount * (price/100)
                        WHEN redemption_status = true AND price < 0 THEN amount * (100/ABS(price))
                        ELSE -amount
                    END as profit
                FROM dailybetdata
                WHERE executed = true
                AND date_created::date = CURRENT_DATE - INTERVAL '1 day'
                AND redemption_status IS NOT NULL
                ORDER BY date_created DESC
            `;

            elizaLogger.debug("Executing query:", query);
            const result = await pool.query(query);
            const bets: BetItem[] = result.rows;
            elizaLogger.debug("Query results:", bets);

            if (bets.length === 0) {
                callback({
                    text: "I didn't have any redeemed bets from yesterday. Check back later for today's action! 🎯",
                    content: [],
                });
                return true;
            }

            const responseText = bets
                .map(
                    (bet) =>
                        `🎯 ${bet.outcome}
                        Amount: $${Number(bet.amount).toFixed(2)}
                        ${bet.redemption_status ? (Number(bet.profit) > 0 ? "✅ Won" : "❌ Lost") : "⏳ Pending"}
                        ${bet.profit ? `Profit: ${Number(bet.profit) > 0 ? "+" : ""}$${Number(bet.profit).toFixed(2)}` : ""}
                        Time: ${new Date(bet.date_created).toLocaleTimeString(
                            "en-US",
                            {
                                timeZone: "America/New_York",
                            }
                        )} EST`
                )
                .join("\n\n");

            // Calculate total profit/loss with proper number conversion
            const totalProfit = bets.reduce(
                (sum, bet) => sum + (bet.profit ? Number(bet.profit) : 0),
                0
            );

            callback({
                text: `${responseText}\n\nTotal ${totalProfit >= 0 ? "Profit" : "Loss"}: ${totalProfit >= 0 ? "+" : ""}$${totalProfit.toFixed(2)} 💰`,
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
