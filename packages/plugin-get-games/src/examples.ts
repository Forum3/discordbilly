import { ActionExample } from "@elizaos/core";

export const getGamesExamples: ActionExample[][] = [
    [
        {
            user: "{{user1}}",
            content: {
                text: "I wonder what NBA games are on today?",
            },
        },
        {
            user: "{{agent}}",
            content: {
                action: "GET_GAMES",
            },
        },
    ],
    [
        {
            user: "{{user1}}",
            content: {
                text: "Can you tell me what games are happening today?",
            },
        },
        {
            user: "{{agent}}",
            content: {
                action: "GET_GAMES",
            },
        },
    ],
    [
        {
            user: "{{user1}}",
            content: {
                text: "What games are scheduled for today?",
            },
        },
        {
            user: "{{agent}}",
            content: {
                action: "GET_GAMES",
            },
        },
    ],
];

export const getStatsExamples: ActionExample[][] = [
    [
        {
            user: "{{user1}}",
            content: {
                text: "Give me the NBA stats.",
            },
        },
        {
            user: "{{agent}}",
            content: {
                text: "Which NBA team would you like the stats for?",
            },
        },
    ],
    [
        {
            user: "{{user1}}",
            content: {
                text: "Lakers",
            },
        },
        {
            user: "{{agent}}",
            content: {
                text: "Let me fetch the stats for the Lakers vs Clippers game.",
                action: "GET_STATS",
                parameters: {
                    sport: "NBA",
                    game: "Lakers",
                },
            },
        },
    ],
];
