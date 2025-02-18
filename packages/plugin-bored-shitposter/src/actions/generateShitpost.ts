import {
    Action,
    IAgentRuntime,
    Memory,
    State,
    elizaLogger,
    ModelClass,
    generateText,
    composeContext
} from "@elizaos/core";

const shitpostTemplate = `
TASK: Create a humorous sports shitpost based on the provided sports news.

CONTEXT:
Sports News: {{sportsNews}}

REQUIREMENTS:
- Be funny but not offensive
- Include relevant emojis
- Reference sports betting/gambling culture
- Keep it under 280 characters
- Write in a degen sports bettor style
- Focus on the most interesting/memeable aspect of the news

EXAMPLES:
1. "can't believe i parlayed Warriors -7.5 with the over 🤡 fade me fam 📉 eating ramen for the next month 🍜"
2. "Lebron really dropped 40/15/12 at age 39 👑 my GOAT would never lose to father time 🐐 mortgage on Lakers ML was free money 💰"
3. "fading public money on Duke -9.5 was the easiest fade of my life 💅 sharps eating good tonight 🍽️ public in shambles 📉"

IMPORTANT: Respond with ONLY the shitpost text. No additional commentary or explanation.
`;

export const generateShitpostAction: Action = {
    name: "GENERATE_SPORTS_SHITPOST",
    description: "Generates and posts sports-related shitposts when bored",
    handler: async (
        runtime: IAgentRuntime,
        message: Memory,
        state?: State
    ) => {
        try {
            // 1. Get sports news
            const sportsAction = runtime.actions.find(a => a.name === "GET_SPORTS_NEWS");
            if (!sportsAction) {
                throw new Error("GET_SPORTS_NEWS action not found");
            }

            let newsData = "";
            await sportsAction.handler(runtime, message, state, {}, (response) => {
                newsData = response.text;
            });

            elizaLogger.info("[ShitpostGenerator] Got sports news:", newsData);

            // 2. Generate shitpost
            const context = composeContext({
                template: shitpostTemplate,
                state: {
                    sportsNews: newsData
                }
            });

            const shitpost = await generateText({
                runtime,
                context,
                modelClass: ModelClass.SMALL
            });

            elizaLogger.info("[ShitpostGenerator] Generated shitpost:", shitpost);

            // 3. Post to Discord
            const discordClient = runtime.clients.discord?.client;
            if (discordClient) {
                const channelId = runtime.getSetting("SHITPOST_CHANNEL_ID") || process.env.DISCORD_CHANNEL_ID;
                const channel = await discordClient.channels.fetch(channelId);
                if (channel?.isTextBased()) {
                    await channel.send(shitpost);
                    elizaLogger.info("[ShitpostGenerator] Posted to Discord");
                }
            }

            // 4. Post to Twitter
            const twitterAction = runtime.actions.find(a => a.name === "POST_TWEET");
            if (twitterAction) {
                await twitterAction.handler(runtime, {
                    ...message,
                    content: { text: shitpost }
                }, state);
                elizaLogger.info("[ShitpostGenerator] Posted to Twitter");
            }

            return {
                success: true,
                message: "Shitpost generated and posted successfully",
                shitpost
            };
        } catch (error) {
            elizaLogger.error("[ShitpostGenerator] Error:", error);
            return {
                success: false,
                error: error instanceof Error ? error.message : String(error)
            };
        }
    }
};