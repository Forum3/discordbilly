export const getSportsNewsTemplate = `Respond with a JSON object containing sport and category information for news data.
Extract the sport from the most recent message. If no specific sport is provided, use "all".

The response must include:
- sport: The sport name (e.g., "basketball", "football", "baseball")
- category: The category (e.g., "news", "scores", "stats")

Example response:
\`\`\`json
{
    "sport": "basketball",
    "category": "news"
}
\`\`\`
{{recentMessages}}
Extract the sport and category from the most recent message.
Respond with a JSON markdown block containing both sport and category.`;

export const getScoresTemplate = `Respond with a JSON object containing sport information for scores data.
Extract the sport from the most recent message. If no specific sport is provided, respond with an error.

The response must include:
- sport: The sport name
- timeframe: "live", "today", or "recent"

Example response:
\`\`\`json
{
    "sport": "baseball",
    "timeframe": "today"
}
\`\`\`
{{recentMessages}}`;
