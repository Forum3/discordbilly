import {
    Evaluator,
    IAgentRuntime,
    Memory,
    State,
    elizaLogger
} from "@elizaos/core";

// Keep track of last check time
let lastCheck = 0;
const CHECK_INTERVAL = 30 * 60 * 1000; // 30 minutes

export const boredShitposterEvaluator: Evaluator = {
    name: "BORED_SHITPOSTER",
    alwaysRun: true,
    description: "Monitors agent's boredom level and triggers shitposting when bored",
    validate: async (runtime: IAgentRuntime, message: Memory): Promise<boolean> => {
        const now = Date.now();
        if (now - lastCheck < CHECK_INTERVAL) {
            return false;
        }
        lastCheck = now;
        return true;
    },
    handler: async (runtime: IAgentRuntime, message: Memory, state?: State) => {
        try {
            // Get boredom level
            const boredomProvider = runtime.providers.find(p => p.name === "boredom");
            if (!boredomProvider) {
                elizaLogger.error("[BoredShitposter] Boredom provider not found");
                return null;
            }

            const boredomLevel = await boredomProvider.get(runtime, message, state);
            elizaLogger.info("[BoredShitposter] Current boredom level:", boredomLevel);

            // If boredom level indicates disengagement, generate a shitpost
            if (
                boredomLevel.includes("feeling disengaged") ||
                boredomLevel.includes("very bored") ||
                boredomLevel.includes("struggling to maintain interest")
            ) {
                elizaLogger.info("[BoredShitposter] Agent is bored, generating shitpost...");

                const shitpostAction = runtime.actions.find(a => a.name === "GENERATE_SPORTS_SHITPOST");
                if (!shitpostAction) {
                    elizaLogger.error("[BoredShitposter] Shitpost action not found");
                    return null;
                }

                const result = await shitpostAction.handler(runtime, message, state);
                elizaLogger.info("[BoredShitposter] Shitpost result:", result);

                return result;
            }

            elizaLogger.info("[BoredShitposter] Agent not bored enough to shitpost");
            return null;
        } catch (error) {
            elizaLogger.error("[BoredShitposter] Error:", error);
            return null;
        }
    }
};