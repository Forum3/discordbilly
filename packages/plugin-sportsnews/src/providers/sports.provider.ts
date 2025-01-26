// src/providers/newsDigest.provider.ts
import { Provider, IAgentRuntime, Memory, State } from "@elizaos/core";
import Parser from "rss-parser";
import * as cheerio from "cheerio";

interface NewsItem {
    title: string;
    link: string;
    pubDate: string;
    content: string;
    source: string;
}

// Add your favorite news sources here!
const RSS_FEEDS = [
    {
        title: "Your Fox News Sports Source",
        url: "https://api.foxsports.com/v2/content/optimized-rss?partnerKey=MB0Wehpmuj2lUhuRhQaafhBjAJqaPU244mlTDK1i&size=30",
    },
    { title: "Deadspin", url: "https://deadspin.com/rss/" },
    // Add more feeds as needed
];

const parser = new Parser();

export const sportsNewsProvider: Provider = {
    get: async (
        _runtime: IAgentRuntime,
        message: Memory,
        _state?: State
    ): Promise<string> => {
        try {
            // Check if this is a news-related request
            const text = message.content.text.toLowerCase().trim();
            const hasNews = text.includes("news");
            const hasSecurity =
                text.includes("security") || text.includes("cyber");

            if (!hasNews || !hasSecurity) {
                return "";
            }

            // You can customize these keywords based on what you want to filter out
            const unwantedKeywords = ["trending", "price", "stocks"];
            if (unwantedKeywords.some((keyword) => text.includes(keyword))) {
                return "";
            }

            const last24Hours = Date.now() - 24 * 60 * 60 * 1000;
            const allNews: NewsItem[] = [];

            // Fetch from your RSS feeds
            for (const feed of RSS_FEEDS) {
                try {
                    const feedData = await parser.parseURL(feed.url);
                    const item = feedData.items[0];

                    if (item) {
                        const pubDate = new Date(item.pubDate || "").getTime();
                        if (pubDate > last24Hours) {
                            // Get the full article
                            const response = await fetch(item.link || "");
                            const html = await response.text();
                            const $ = cheerio.load(html);

                            // Customize this selector based on your news sources
                            const content = $(".article-content").text();

                            allNews.push({
                                title: item.title || "",
                                link: item.link || "",
                                pubDate: item.pubDate || "",
                                content: content.trim(),
                                source: feed.title,
                            });
                        }
                    }
                } catch (error) {
                    console.error(`Error fetching ${feed.title}:`, error);
                    // Continue with other feeds
                }
            }

            // Get the latest stories
            const topStories = allNews
                .sort(
                    (a, b) =>
                        new Date(b.pubDate).getTime() -
                        new Date(a.pubDate).getTime()
                )
                .slice(0, 3);

            // Format your digest however you like!
            return topStories
                .map(
                    (story) => `
📰 ${story.title}
Source: ${story.source}
Published: ${new Date(story.pubDate).toLocaleString()}
Summary: ${story.content.substring(0, 250)}...

Read more: ${story.link}
      `
                )
                .join("\n\n");
        } catch (error) {
            console.error("Error in newsDigest provider:", error);
            return "Unable to fetch news stories right now. Please try again later.";
        }
    },
};
