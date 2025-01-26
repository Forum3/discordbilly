import { elizaLogger } from "@elizaos/core";
//import { generateMessageResponse } from "@elizaos/core";
import {
    Action,
    HandlerCallback,
    IAgentRuntime,
    Memory,

    //ModelClass,
    State,
} from "@elizaos/core";
import Parser from "rss-parser";

interface NewsItem {
    title: string;
    link: string;
    pubDate: string;
    content: string;
    source: string;
}

const RSS_FEEDS = [
    {
        title: "Your Fox News Sports Source",
        url: "https://api.foxsports.com/v2/content/optimized-rss?partnerKey=MB0Wehpmuj2lUhuRhQaafhBjAJqaPU244mlTDK1i&size=30",
    },
    { title: "Deadspin", url: "https://deadspin.com/rss/" },
];

const parser = new Parser();

export const getSportsNews: Action = {
    name: "SPORTS_NEWS",
    similes: [
        "NEWS",
        "SPORTS",
        "SPORTS_NEWS",
        "LATEST_SPORTS",
        "SPORTS_UPDATE",
    ],
    description: "Fetch the latest sports news",
    validate: async () => true, // Add validations if needed
    handler: async (
        runtime: IAgentRuntime,
        message: Memory,
        state: State,
        _options: { [key: string]: unknown },
        callback: HandlerCallback
    ) => {
        try {
            // Initialize/update state
            state = await runtime.composeState(message);

            // Check if the user's request is relevant
            const text = message.content.text.toLowerCase().trim();
            const hasNews = ["news", "sports"].some((word) =>
                text.includes(word)
            );

            if (!hasNews) {
                elizaLogger.info("No sports news-related intent detected.");
                return false;
            }

            const last24Hours = Date.now() - 24 * 60 * 60 * 1000;
            const allNews: NewsItem[] = [];

            for (const feed of RSS_FEEDS) {
                try {
                    const feedData = await parser.parseURL(feed.url);

                    feedData.items.forEach((item) => {
                        const pubDate = new Date(item.pubDate || "").getTime();
                        if (pubDate > last24Hours) {
                            allNews.push({
                                title: item.title || "Untitled",
                                link: item.link || "",
                                pubDate: item.pubDate || "",
                                content: item.content || "",
                                source: feed.title,
                            });
                        }
                    });
                } catch (error) {
                    elizaLogger.error(
                        `Error fetching data from feed ${feed.title}:`,
                        error
                    );
                }
            }

            if (allNews.length === 0) {
                callback({
                    text: "No recent sports news available.",
                    content: {},
                });
                return true;
            }

            const latestNews = allNews
                .sort(
                    (a, b) =>
                        new Date(b.pubDate).getTime() -
                        new Date(a.pubDate).getTime()
                )
                .slice(0, 3);

            const responseText = latestNews
                .map(
                    (news) => `
📰 ${news.title}
Source: ${news.source}
Published: ${new Date(news.pubDate).toLocaleString()}
Summary: ${news.content.substring(0, 150)}...

Read more: ${news.link}
                    `
                )
                .join("\n\n");

            callback({
                text: responseText,
                content: latestNews,
            });

            elizaLogger.success("Successfully fetched sports news.");
            return true;
        } catch (error) {
            elizaLogger.error("Error in GET_SPORTS_NEWS handler:", error);

            callback({
                text: "Unable to fetch sports news at the moment. Please try again later.",
                content: { error: error.message },
            });

            return false;
        }
    },
    examples: [
        [
            {
                user: "{{user1}}",
                content: { text: "What's happening in sports today?" },
            },
            {
                user: "{{qBot}}",
                content: {
                    text: "Here's the latest in sports:\n🏆 Latest sports headlines...",
                    action: "SPORTS_NEWS",
                },
            },
        ],
    ],
} as Action;
