import { ActionExample } from "@elizaos/core";

export const getSportsNewsExamples: ActionExample[][] = [
    [
        {
            user: "{{user1}}",
            content: {
                text: "What's the latest NBA news?",
            },
        },
        {
            user: "{{agent}}",
            content: {
                text: "I'll get the latest NBA news for you.",
                action: "GET_SPORTS_NEWS",
            },
        },
        {
            user: "{{agent}}",
            content: {
                text: "Here are the latest NBA headlines and updates...",
            },
        },
    ],
    [
        {
            user: "{{user1}}",
            content: {
                text: "Show me today's baseball scores",
            },
        },
        {
            user: "{{agent}}",
            content: {
                text: "I'll fetch today's baseball scores.",
                action: "GET_SCORES",
            },
        },
        {
            user: "{{agent}}",
            content: {
                text: "Here are today's baseball scores...",
            },
        },
    ],
];

export const getScoresExamples: ActionExample[][] = [
    [
        {
            user: "{{user1}}",
            content: {
                text: "What's the score of the Lakers game?",
            },
        },
        {
            user: "{{agent}}",
            content: {
                text: "I'll check the Lakers game score.",
                action: "GET_SCORES",
            },
        },
        {
            user: "{{agent}}",
            content: {
                text: "The Lakers are currently...",
            },
        },
    ],
];
