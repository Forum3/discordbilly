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
import { getSportsNewsTemplate } from "../templates";
import { getSportsNewsExamples } from "../examples";
import { createSportsService } from "../services";

export const getSportsNewsAction: Action = {
    name: "GET_SPORTS_NEWS",
    similes: [
        "SPORTS_NEWS",
        "SPORTS_UPDATES",
        "SPORTS_HEADLINES",
        "SPORTS_COVERAGE",
    ],
    description: "Get the latest sports news and updates",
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

        const newsContext = composeContext({
            state,
            template: getSportsNewsTemplate,
        });

        const content = await generateMessageResponse({
            runtime,
            context: newsContext,
            modelClass: ModelClass.SMALL,
        });

        if (!content?.sport || typeof content.sport !== "string") {
            return;
        }

        const config = await validateSportsConfig(runtime);
        const sportsService = createSportsService(
            config.SPORTS_API_KEY,
            config.NEWS_API_KEY
        );

        try {
            const newsData = await sportsService.getSportsNews(content.sport);
            elizaLogger.success(
                `Successfully fetched sports news for ${content.sport}`
            );

            if (callback) {
                const summaries = newsData.articles
                    .slice(0, 3)
                    .map(
                        (article) =>
                            `${article.title}\n${article.summary || ""}\n`
                    )
                    .join("\n");

                callback({
                    text: `Here are the latest ${content.sport} headlines:\n\n${summaries}`,
                    content: newsData,
                });

                return true;
            }
        } catch (error) {
            elizaLogger.error("Error in GET_SPORTS_NEWS handler:", error);

            callback({
                text: `Error fetching sports news: ${error.message}`,
                content: { error: error.message },
            });

            return false;
        }

        return;
    },
    examples: getSportsNewsExamples,
} as Action;
