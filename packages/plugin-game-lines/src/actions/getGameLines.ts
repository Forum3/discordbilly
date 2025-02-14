import { Action, ActionExample, IAgentRuntime, Memory, State } from "@elizaos/core";

export const getGameLinesAction: Action = {
    name: "GET_GAME_LINES",
    similes: ["FETCH_GAME_LINES", "GET_LINES", "CHECK_GAME_LINES"],
    description: "Get NBA game lines (spreads, totals, moneylines) for today's games",
    validate: async (_runtime: IAgentRuntime, _message: Memory) => true,
    handler: async (runtime: IAgentRuntime, message: Memory, state?: State) => {
        try {
            // Find the provider with name "gameLines"
            const linesProvider = runtime.providers.find((p: any) => p.name === "gameLines");
            if (!linesProvider) {
                return {
                    text: "Game lines provider not found",
                    success: false
                };
            }
            const lines = await linesProvider.get(runtime, message, state);
            return {
                text: lines,
                success: true
            };
        } catch (error) {
            console.error("Error in game lines handler:", error);
            return {
                text: "Failed to fetch game lines",
                success: false
            };
        }
    },
    examples: [
        [
            {
                user: "{{user1}}",
                content: { text: "What's the spread for the Lakers game tonight?" }
            },
            {
                user: "{{user2}}",
                content: {
                    text: "Let me check the game lines for the Lakers...",
                    action: "GET_GAME_LINES"
                }
            }
        ],
        [
            {
                user: "{{user1}}",
                content: { text: "Show me all the moneylines for tonight's games" }
            },
            {
                user: "{{user2}}",
                content: {
                    text: "I'll fetch the moneylines for all NBA games...",
                    action: "GET_GAME_LINES"
                }
            }
        ]
    ] as ActionExample[][]
};