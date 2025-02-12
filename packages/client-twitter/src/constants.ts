export const TWITTER_INTERVALS = {
    POST_INTERVAL_MIN: 60 * 60 * 1000, // 10 minutes minimum
    POST_INTERVAL_MAX: 90 * 60 * 1000, // 90 minutes maximum
    ACTION_INTERVAL: 20 * 60 * 1000, // 20 minutes between any actions
    RETWEET_INTERVAL: 90 * 60 * 1000, // 90 minutes for retweets
    QUOTE_INTERVAL: 90 * 60 * 1000, // 30 minutes for quote tweets
    TWEET_INTERVAL: 90 * 60 * 1000, // 60 minutes for original tweets
    ACTION_COOLDOWN: 20 * 60 * 1000, // 20 minutes between ANY actions
    GUIDED_TWEET_MIN_HOURS: 60 * 60 * 1000, // 1 hours minimum
    GUIDED_TWEET_MAX_HOURS: 3 * 60 * 60 * 1000, // 3 hours maximum
    USER_INTERACTION_COOLDOWN: 30 * 60 * 1000, // 30 minutes between interactions with same user
};
