import { composeContext, elizaLogger } from "@elizaos/core";
import { generateMessageResponse } from "@elizaos/core";
import {
    Action,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    ModelClass,
    State,
} from "@elizaos/core";
import { validateSportsConfig } from "../environment";
import { getScoresTemplate } from "../templates";
import { getScoresExamples } from "../examples";
import { createSportsService } from "../services";

export const getScoresAction: Action = {
    name: "GET_SCORES",
    similes: ["SPORTS_SCORES", "GAME_SCORES", "MATCH_RESULTS", "LIVE_SCORES"],
    description: "Get current or recent sports scores",
    validate: async (runtime: IAgentRuntime) => {
        await validateSportsConfig(runtime);
        return true;
    },
    handler: async (
        runtime: IAgentRuntime,
        message: Memory,
        state: State,
        _options: { [key: string]: unknown },
        callback: HandlerCallback
    ) => {
        if (!state) {
            state = (await runtime.composeState(message)) as State;
        }
        state = await runtime.updateRecentMessageState(state);

        const scoresContext = composeContext({
            state,
            template: getScoresTemplate,
        });

        const content = await generateMessageResponse({
            runtime,
            context: scoresContext,
            modelClass: ModelClass.SMALL,
        });

        if (!content?.sport || typeof content.sport !== "string") {
            callback({
                text: "Please specify a valid sport to get scores for.",
                content: { error: "Invalid sport specified" },
            });
            return false;
        }

        const config = await validateSportsConfig(runtime);
        const sportsService = createSportsService(
            config.SPORTS_API_KEY,
            config.NEWS_API_KEY
        );

        try {
            const scores = await sportsService.getLatestScores(content.sport);
            elizaLogger.success(
                `Successfully fetched scores for ${content.sport}`
            );

            if (callback) {
                const scoresSummary = scores
                    .map(
                        (game) =>
                            `${game.homeTeam} ${game.homeScore} - ${game.awayScore} ${game.awayTeam} (${game.status})`
                    )
                    .join("\n");

                callback({
                    text: `Here are the ${content.sport} scores:\n\n${scoresSummary}`,
                    content: scores,
                });

                return true;
            }
        } catch (error) {
            elizaLogger.error("Error in GET_SCORES handler:", error);

            callback({
                text: `Error fetching scores: ${error.message}`,
                content: { error: error.message },
            });

            return false;
        }

        return;
    },
    examples: getScoresExamples,
} as Action;
