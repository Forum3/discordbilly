import { elizaLogger } from "@elizaos/core";
import {
    Action,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    State,
    CacheOptions,
} from "@elizaos/core";
import { generatePerplexitySearch } from "../generation";

// Helper function to format individual sport games in a casual style
function formatSportGames(gamesText: string): string {
    console.log("Raw gamesText:", gamesText); // Add a log to check the data format
    // Check if there's actual game data
    if (gamesText.includes("No games found") || !gamesText.includes("|")) {
        return "No games scheduled for today.";
    }

    // Split the text into lines and find the table rows
    const lines = gamesText.split("\n");
    const gameLines = lines.filter(
        (line) => line.includes("|") && !line.includes("Away Team")
    );

    if (!gameLines.length) {
        return "No games found.";
    }

    const formattedGames = gameLines
        .map((line) => {
            const [away, home, time] = line
                .split("|")
                .map((cell) => cell.trim());
            if (!away || !home || !time) return null;
            return `- ${away} vs ${home} at ${time}`;
        })
        .filter((game) => game !== null)
        .join("\n");

    return "🏀 NBA Games Today:\n" + formattedGames;
}

export const getGames: Action = {
    name: "GET_GAMES",
    similes: [
        "GET_GAMES",
        "GAMES",
        "SCHEDULE",
        "MATCHES",
        "SPORTS",
        "TODAY",
        "SPORTS_SCHEDULE",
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
            const cacheKey = `games_${now.toISOString().split("T")[0]}`;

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
                await runtime.cacheManager.set(cacheKey, allGames, {
                    ttl: 86400,
                } as CacheOptions);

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

    examples: [
        [
            {
                user: "{{user1}}",
                content: {
                    text: "What games are on today?",
                },
            },
            {
                user: "{{agent}}",
                content: {
                    text: "For which sport?",
                },
            },
            {
                user: "{{user1}}",
                content: {
                    text: "Basketball",
                },
            },
            {
                user: "{{agent}}",
                content: {
                    text: "Let me check today's basketball games for you.",
                    action: "GET_GAMES",
                },
            },
            {
                user: "{{agent}}",
                content: {
                    text: "Today's NBA games: Lakers vs. Warriors at 7:00 PM ET, Celtics vs. Heat at 8:30 PM ET.",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "Are there any soccer matches today?",
                },
            },
            {
                user: "{{agent}}",
                content: {
                    text: "I'll check today's soccer matches for you.",
                    action: "GET_TODAYS_SPORTS_GAMES",
                },
            },
            {
                user: "{{agent}}",
                content: {
                    text: "Today's soccer matches: Manchester United vs. Arsenal at 3:00 PM GMT, Real Madrid vs. Barcelona at 5:00 PM GMT.",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "What time is the Yankees game today?",
                },
            },
            {
                user: "{{agent}}",
                content: {
                    text: "I'll check the Yankees' schedule for today.",
                    action: "GET_TODAYS_SPORTS_GAMES",
                },
            },
            {
                user: "{{agent}}",
                content: {
                    text: "The New York Yankees are playing the Boston Red Sox at 7:05 PM ET.",
                },
            },
        ],
    ],
} as Action;

export default getGames;
