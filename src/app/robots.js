// Trip links are private invitations: search engines stay out (every page also says noindex).
// Chat apps may read a trip link, or they could not show its picture.
export default function robots() {
  return {
    rules: [
      { userAgent: ["facebookexternalhit", "Facebot", "WhatsApp", "TelegramBot", "Twitterbot", "Slackbot", "Discordbot", "LinkedInBot"], allow: "/t/", disallow: "/api/" },
      { userAgent: "*", disallow: "/" },
    ],
  };
}
