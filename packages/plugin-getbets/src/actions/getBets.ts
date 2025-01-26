import { elizaLogger } from "@elizaos/core";
import {
    Action,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    State,
} from "@elizaos/core";

interface BetItem {
    conditionId: string;
    outcome: string;
    price: number;
    amount: number;
}

const BETS_API_ENDPOINT = "https://polymarketplayground.onrender.com/get_bets";

export const getBets: Action = {
    name: "SPORTS_BETS",
    similes: ["BETS", "BETTING", "ODDS", "WAGERS", "PREDICTIONS"],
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
            const response = await fetch(BETS_API_ENDPOINT, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({}),
            });

            const text = await response.text();

            // Clean and parse the response
            const jsonObjects: BetItem[] = text
                .split("\n")
                .filter((line) => line.trim().startsWith("{"))
                .map((line) => {
                    try {
                        return JSON.parse(line);
                    } catch (e) {
                        elizaLogger.error("Failed to parse bet:", line);
                        return null;
                    }
                })
                .filter((bet) => bet !== null);

            const responseText = jsonObjects
                .map(
                    (bet) => `
        💰 ${bet.outcome}
        Price: ${(bet.price * 100).toFixed(2)}%
        Amount: $${bet.amount.toFixed(2)}
        ID: ${bet.conditionId.slice(0, 8)}...
                `
                )
                .join("\n\n");

            callback({
                text: `Here are the latest betting opportunities:\n${responseText}`,
                content: jsonObjects,
            });

            return true;
        } catch (error) {
            elizaLogger.error("Error details:", {
                name: error.name,
                message: error.message,
                text: error.text,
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
