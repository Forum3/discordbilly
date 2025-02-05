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
}

export const getBets: Action = {
    name: "SPORTS_BETS",
    similes: ["BETS", "BETTING", "ODDS", "WAGERS", "PREDICTIONS", "LINES"],
    description: "Fetch today's placed sports betting activity",
    validate: async () => true,
    handler: async (
        runtime: IAgentRuntime,
        message: Memory,
        state: State,
        _options: { [key: string]: unknown },
        callback: HandlerCallback
    ) => {
        try {
            const query = `
                SELECT condition_id, outcome, price, amount, date_created, executed
                FROM dailybetdata
                WHERE executed = true
                AND date_created::date = CURRENT_DATE
                ORDER BY amount DESC
                LIMIT 10
            `;

            const result = await pool.query(query);
            const bets: BetItem[] = result.rows;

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
                        `🎯 I placed $${Number(bet.amount).toFixed(2)} on ${bet.outcome}`
                )
                .join("\n");

            callback({
                text: `Here are my bets for today:\n\n${responseText}`,
                content: bets,
            });

            return true;
        } catch (error: unknown) {
            const err = error as Error;
            elizaLogger.error("Error fetching bets:", {
                name: err.name,
                message: err.message,
                stack: err.stack,
            });

            callback({
                text: "Error retrieving today's bets. Please try again later.",
                content: { error: err.message },
            });
            return false;
        }
    },
    examples: [
        [
            {
                user: "{{user1}}",
                content: {
                    text: "Show me your bets",
                },
            },
            {
                user: "{{Billy}}",
                content: {
                    text: "🔥 These picks are looking solid:\n✅ Team A ML\n✅ Player B Over 25.5 pts\n✅ Game C Over 215.5\nCheck the latest odds here!",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "Any underdog picks that could cash big tonight?",
                },
            },
            {
                user: "{{Billy}}",
                content: {
                    text: "👀 Keep an eye on these sleepers:\n🐶 Team X (+220)\n🐶 Player Y to hit 2+ threes (+180)\nMight be worth a sprinkle! 🍀",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "What's the best bet for the late-night game?",
                },
            },
            {
                user: "{{Billy}}",
                content: {
                    text: "🌙 Late-night lock? Team Z -3.5 looks juicy, and Player W over 8.5 rebounds is getting a lot of love. Thoughts?",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "Who's the public hammering tonight?",
                },
            },
            {
                user: "{{Billy}}",
                content: {
                    text: "📊 Heavy public money is coming in on Team A (-6.5) and Player B Over 27.5 points. Might be worth a fade? 🤔",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "Thinking of a same-game parlay. Any good combos?",
                },
            },
            {
                user: "{{Billy}}",
                content: {
                    text: "🎯 Try this SGP:\n✅ Team C ML\n✅ Player X Over 22.5 pts\n✅ Over 210.5 total points\n+550 odds! Worth a shot? 👀",
                },
            },
        ],
    ],
} as Action;
