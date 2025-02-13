import { elizaLogger } from "@elizaos/core";
import {
    Action,
    ActionExample,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    State,
    //CacheOptions,
} from "@elizaos/core";
import { generatePerplexitySearch } from "../generation";
import { getGamesExamples } from "../examples";

// Helper function to format individual sport games in a casual style
function formatSportGames(gamesText: string): string {
    console.log("Raw gamesText:", gamesText);

    const gameRegex = /([\w\s]+) @ ([\w\s]+)\s+(\d{1,2}:\d{2} [APM]{2})?/g;
    let match;
    const formattedGames = [];

    while ((match = gameRegex.exec(gamesText)) !== null) {
        const away = match[1].trim();
        const home = match[2].trim();
        const time = match[3] ? `at ${match[3]}` : "(Time TBD)";
        formattedGames.push(`🏀 ${away} vs ${home} ${time}`);
    }

    if (!formattedGames.length) {
        return gamesText;
    }

    return "🏀 NBA Games Today:\n" + formattedGames.join("\n");
}

export const getGames: Action = {
    name: "GET_GAMES",
    similes: [
        "GET_GAMES",
        "GAMES",
        "SCHEDULE",
        "PLAYING",
        "LINES",
        "MATCHES",
        "SPORTS",
        "TODAY",
        "SPORTS_SCHEDULE",
        "NBA",
        "BASKETBALL",
        "SCORE",
        "BETS",
        "BETTING_LINES",
        "GAMEDAY",
        "UPCOMING_GAMES",
        "SPORTS_EVENTS",
        "SPORTS_LIST",
        "NBA_SCHEDULE",
        "WHAT_GAMES",
        "TODAY'S_GAMES",
        "GAMES_TODAY",
        "SPORTS_TODAY",
        "EVENTS_TODAY",
        "NBA_TODAY",
        "TODAY_IN_SPORTS",
        "MATCHUP",
        "GAME_TIME",
        "GAME_INFO",
        "LIVE_GAMES",
        "SCHEDULED_GAMES",
    ],
    description:
        "Get today's sports games schedule and reformat the response to be easy to read.",
    validate: async (runtime: IAgentRuntime) => {
        return !!runtime.getSetting("PERPLEXITY_API_KEY");
    },
    handler: async (
        runtime: IAgentRuntime,
        message: Memory,
        state: State,
        _options: { [key: string]: unknown },
        callback: HandlerCallback
    ) => {
        try {
            const now = new Date();
            const formatter = new Intl.DateTimeFormat("en-US", {
                timeZone: "America/New_York",
                weekday: "long",
                year: "numeric",
                month: "long",
                day: "numeric",
            });
            const fullDate = formatter.format(now);

            // Create cache key based on the date
            //const cacheKey = `games_${now.toISOString().split("T")[0]}`;

            // Try to get from cache first
            // const cachedGames = await runtime.cacheManager.get(cacheKey);
            // if (cachedGames) {
            //     elizaLogger.log("Retrieved games from cache");
            //     await callback({
            //         text: formatSportGames(cachedGames),
            //     });
            //     return true;
            // }

            elizaLogger.log(`Fetching games schedule for ${fullDate}`);

            const sports = ["NBA"];
            let allGames = "";

            for (const sport of sports) {
                const query = `What ${sport} games are scheduled for today (${fullDate})? Include start times and betting lines if available. Format the response clearly and concisely so it is easy to read.`;
                const { text } = await generatePerplexitySearch(query, runtime);
                allGames += `${sport} Games:\n${formatSportGames(text)}\n\n`;
            }

            if (allGames) {
                // Store in cache for 30 minutes (1800 seconds)
                // await runtime.cacheManager.set(cacheKey, allGames, {
                //     ttl: 86400,
                // } as CacheOptions);

                await callback({
                    text: formatSportGames(allGames),
                });
                return true;
            } else {
                elizaLogger.error("No games data found.");
                return false;
            }
        } catch (error) {
            elizaLogger.error("Error fetching games schedule:", error);
            await callback({
                text: "Sorry, I encountered an error while fetching the games schedule. Please try again later.",
            });
            return false;
        }
    },

    examples: getGamesExamples as ActionExample[][],
} as Action;

export default getGames;
