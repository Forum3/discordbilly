import { elizaLogger } from "@elizaos/core";
import {
    Action,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    State,
} from "@elizaos/core";
import pkg from "pg";
const { Pool } = pkg;
interface BetItem {
    condition_id: string;
    outcome: string;
    price: number;
    amount: number;
}

export const getBets: Action = {
    name: "SPORTS_BETS",
    similes: ["BETS", "BETTING", "ODDS", "WAGERS", "PREDICTIONS", "LINES"],
    description: "Fetch the latest optimized sports betting opportunities",
    validate: async () => true,
    handler: async (
        runtime: IAgentRuntime,
        message: Memory,
        state: State,
        _options: { [key: string]: unknown },
        callback: HandlerCallback
    ) => {
        try {
            const pool = new Pool({
                connectionString:
                    "postgresql://neondb_owner:JRPmb0YeDj1n@ep-soft-sun-a5c7o9gz-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require",
            });

            const query = `
                SELECT condition_id, outcome, price, amount, date_created
                FROM dailybetdata
                WHERE executed = false
                AND date_created >= NOW() - INTERVAL '24 hours'
                ORDER BY amount DESC
                LIMIT 5
            `;

            const result = await pool.query(query);
            const bets: BetItem[] = result.rows;

            if (bets.length === 0) {
                callback({
                    text: "No active betting opportunities found at the moment.",
                    content: [],
                });
                return true;
            }

            const responseText = bets
                .map(
                    (bet) => `
                💰 ${bet.outcome}
                Price: ${(bet.price * 100).toFixed(2)}%
                Amount: $${Number(bet.amount).toFixed(2)}
                ID: ${bet.condition_id.slice(0, 8)}...
                        `
                )
                .join("\n\n");

            callback({
                text: `Here are the latest betting opportunities:\n${responseText}`,
                content: bets,
            });

            return true;
        } catch (error) {
            elizaLogger.error("Error details:", {
                name: error.name,
                message: error.message,
                stack: error.stack,
            });

            callback({
                text: "Error fetching betting data. Please try again later.",
                content: { error: error.message },
            });
            return false;
        }
    },
    examples: [
        [
            {
                user: "{{user1}}",
                content: {
                    text: "Yo, who's the best pick for my parlay tonight?",
                },
            },
            {
                user: "{{qBot}}",
                content: {
                    text: "🔥 These picks are looking solid:\n✅ Team A ML\n✅ Player B Over 25.5 pts\n✅ Game C Over 215.5\nCheck the latest odds here!",
                    action: "SPORTS_BETS",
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
                user: "{{qBot}}",
                content: {
                    text: "👀 Keep an eye on these sleepers:\n🐶 Team X (+220)\n🐶 Player Y to hit 2+ threes (+180)\nMight be worth a sprinkle! 🍀",
                    action: "SPORTS_BETS",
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
                user: "{{qBot}}",
                content: {
                    text: "🌙 Late-night lock? Team Z -3.5 looks juicy, and Player W over 8.5 rebounds is getting a lot of love. Thoughts?",
                    action: "SPORTS_BETS",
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
                user: "{{qBot}}",
                content: {
                    text: "📊 Heavy public money is coming in on Team A (-6.5) and Player B Over 27.5 points. Might be worth a fade? 🤔",
                    action: "SPORTS_BETS",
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
                user: "{{qBot}}",
                content: {
                    text: "🎯 Try this SGP:\n✅ Team C ML\n✅ Player X Over 22.5 pts\n✅ Over 210.5 total points\n+550 odds! Worth a shot? 👀",
                    action: "SPORTS_BETS",
                },
            },
        ],
    ],
} as Action;
