/* Hindi for notification titles/messages created by the server (see backend services: notify / notify_admins). */
export const notifications: Record<string, string> = {
  "New subscription request": "रोज़ के पानी की नई माँग",
  "Subscription cancellation requested": "रोज़ का पानी बंद करने की माँग",
  "Delivery cancellation requested": "एक दिन की डिलीवरी छोड़ने की माँग",
  "New order received": "नया ऑर्डर आया",
  "Cancellation requested": "ऑर्डर रद्द करने की माँग",
  "Payment submitted": "ग्राहक ने पैसे भेजे",
  "New delivery assigned": "आपको नई डिलीवरी मिली",
  "Delivery rejected by employee": "डिलीवरी वाले ने डिलीवरी मना की",
  "Delivery cancelled": "डिलीवरी रद्द हो गई",
  "Deliveries back in the queue": "डिलीवरी फिर से बाँटनी हैं",
  "Delivery time changed": "डिलीवरी का समय बदला",
};

export const notificationPatterns: [RegExp, string][] = [
  [/^(\S+) from (.+) - (\d+) cans\/day from (\S+)$/, "$1 - $2 - रोज़ $3 कैन, $4 से"],
  [/^(\S+) from (.+) - (\d+) cans, Rs ([\d.]+)$/, "$1 - $2 - $3 कैन, ₹$4"],
  [/^(\S+): customer submitted payment for verification \(Rs ([\d.]+)\)$/, "$1: ग्राहक ने ₹$2 भेजे - जाँच करें"],
  [/^(\S+) - (\d+) cans on (\S+) (\S+)$/, "$1 - $2 कैन, $3 $4"],
  [/^(.+) rejected (\S+): (.+)$/, "$1 ने $2 मना किया: $3"],
  [/^(\S+) has been cancelled$/, "$1 रद्द हो गया"],
  [/^(.+) was switched off: (\d+) open deliveries need a new delivery person$/, "$1 को बंद किया गया: $2 डिलीवरी किसी और को दें"],
  [/^(\S+) is now on (\S+) (\S+)$/, "$1 अब $2 $3 को है"],
];
