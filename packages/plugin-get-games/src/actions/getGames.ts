import { elizaLogger } from "@elizaos/core";
import {
    Action,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    State,
} from "@elizaos/core";
import { generatePerplexitySearch } from "../generation";

const cleanTextWithCitations = (text: string): string => {
    // Split the text into lines to preserve formatting
    const lines = text.split("\n");

    // Process each line individually
    const cleanedLines = lines.map((line) => {
        // Only process lines that actually contain citations
        if (line.includes("[")) {
            // Remove citations while preserving surrounding context
            let cleaned = line.replace(/\[\d+\](?:\s*,\s*\[\d+\])*/g, "");

            // Fix any double spaces created by citation removal
            cleaned = cleaned.replace(/\s{2,}/g, " ");

            // Fix spacing around punctuation
            cleaned = cleaned.replace(/\s+([.,!?:])/g, "$1");

            return cleaned;
        }

        // Return unchanged lines that don't have citations
        return line;
    });

    // Rejoin the lines with original line breaks
    return cleanedLines.join("\n");
};

const SPORTS_QUERIES = [
    {
        sport: "NBA",
        query: (date: string) =>
            `What NBA games are scheduled for ${date}? Include start times and betting lines if available.`,
    },
    {
        sport: "NHL",
        query: (date: string) =>
            `What NHL games are scheduled for ${date}? Include start times and betting lines if available.`,
    },
    {
        sport: "MLB",
        query: (date: string) =>
            `What MLB games are scheduled for ${date}? Include start times and betting lines if available.`,
    },
];

export const getGames: Action = {
    name: "SPORTS_GAMES",
    similes: ["GAMES", "SCHEDULE", "MATCHES", "PLAYING", "TODAY"],
    description: "Get today's sports games schedule and odds",
    validate: async () => true,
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

            elizaLogger.log(`Fetching games schedule for ${fullDate}`);

            const searches = SPORTS_QUERIES.map(({ sport, query }) =>
                generatePerplexitySearch(query(fullDate), runtime).then(
                    (result) => ({ sport, result })
                )
            );

            const results = await Promise.all(searches);
            const scheduleText = results
                .map(
                    ({ sport, result }) => `
🏆 ${sport} Games:
${cleanTextWithCitations(result.text)}`
                )
                .join("\n\n");

            if (!scheduleText.trim()) {
                callback({
                    text: "No games scheduled for today.",
                    content: [],
                });
                return true;
            }

            callback({
                text: `Today's Games Schedule (${fullDate}):\n${scheduleText}`,
                content: results,
            });

            return true;
        } catch (error) {
            elizaLogger.error("Error fetching games schedule:", error);
            callback({
                text: "Error fetching today's games schedule. Please try again later.",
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
                    text: "What games are on today?",
                },
            },
            {
                user: "{{Billy}}",
                content: {
                    text: "Here are today's scheduled games across major sports leagues:\n🏀 NBA Games\n🏒 NHL Games\n⚾ MLB Games",
                    action: "SPORTS_GAMES",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "Who's playing tonight?",
                },
            },
            {
                user: "{{Billy}}",
                content: {
                    text: "Let me check tonight's schedule for you! Here are all the games happening today.",
                    action: "SPORTS_GAMES",
                },
            },
        ],
    ],
} as Action;
