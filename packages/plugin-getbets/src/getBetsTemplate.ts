export const getBetsTemplate = `Respond with a JSON object containing bet request information.
Extract the betting intent and any specific filters from the most recent message.

The response must include:
- intent: Whether the user is asking about bets ("bets", "none")
- timeframe: The requested timeframe ("today", "week", "all", "none")
- executed: The bet execution status ("executed", "true", "false", "none")
- orderBy: How to order the results ("amount", "date", "none")
- outcome: The team Billy has bet on ("team1", "team2")
- amount: The amount Billy has bet on ("amount", "none")

Example response:
\`\`\`json
{
    "intent": "bets",
    "timeframe": "today",
    "executed": "true",
    "orderBy": "amount",
    "outcome": "team1",
    "amount": "100"
}
\`\`\`
{{recentMessages}}
Extract the betting request information from the most recent message.
Respond with a JSON markdown block containing all required fields.`;
