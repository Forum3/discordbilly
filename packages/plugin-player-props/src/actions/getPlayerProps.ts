import { Action, ActionExample, IAgentRuntime, Memory, State } from "@elizaos/core";

export const getPlayerPropsAction: Action = {
    name: "GET_PLAYER_PROPS",
    similes: ["FETCH_PLAYER_PROPS", "GET_PROPS", "CHECK_PLAYER_PROPS"],
    description: "Get NBA player props for today's games",
    validate: async (_runtime: IAgentRuntime, _message: Memory) => true,
    handler: async (runtime: IAgentRuntime, message: Memory, state?: State) => {
        try {
            // Find the provider with name "playerProps"
            const propsProvider = runtime.providers.find((p: any) => p.name === "playerProps");
            if (!propsProvider) {
                return {
                    text: "Player props provider not found",
                    success: false
                };
            }
            const props = await propsProvider.get(runtime, message, state);
            return {
                text: props,
                success: true
            };
        } catch (error) {
            console.error("Error in player props handler:", error);
            return {
                text: "Failed to fetch player props",
                success: false
            };
        }
    },
    examples: [
        [
            {
                user: "{{user1}}",
                content: { text: "What are Trae Young's props tonight?" }
            },
            {
                user: "{{user2}}",
                content: {
                    text: "Let me check the player props for Trae Young...",
                    action: "GET_PLAYER_PROPS"
                }
            }
        ]
    ] as ActionExample[][]
};