/* Hindi for the help pages (pages/help). Simple spoken Hindi. Button names are inserted by the page, so they always match the screen. */
export const help: Record<string, string> = {
  // page
  Help: "मदद",
  "Help for the owner": "मालिक के लिए मदद",
  "Help for delivery staff": "डिलीवरी वाले के लिए मदद",
  "Tap a topic to see how to do it.": "किसी विषय पर दबाएँ। पढ़ें कि कैसे करना है।",
  "Open help for the owner (admin)": "मालिक (एडमिन) की मदद खोलें",
  "Open help for delivery staff": "डिलीवरी वाले की मदद खोलें",
  "Here you can learn how to order water and how to pay.": "यहाँ सीखें कि पानी कैसे मंगवाना है और पैसे कैसे देने हैं।",
  "This is how to run the shop with this app.": "इस ऐप से दुकान कैसे चलानी है, यह यहाँ है।",
  "This is how to do your delivery work with this app.": "इस ऐप से डिलीवरी का काम कैसे करना है, यह यहाँ है।",
  Tip: "ध्यान दें",
  "Still need help?": "और मदद चाहिए?",
  "Call us or send a WhatsApp message. We will help you.": "हमें फ़ोन करें या WhatsApp पर मैसेज भेजें। हम आपकी मदद करेंगे।",
  "Tap {button}.": "{button} दबाएँ।",

  // order status words
  "Order placed": "ऑर्डर दे दिया",
  "On the way": "रास्ते में है",
  "Which area do you live in?": "आप किस इलाके में रहते हैं?",
  "Areas and their prices": "इलाके और उनके दाम",
  "Add area": "नया इलाका जोड़ें",

  // customer: language
  "Change the language": "भाषा बदलें",
  "Look at the very top of the page.": "पेज के सबसे ऊपर देखें।",
  "Tap {hindi} for Hindi or {english} for English.": "हिंदी के लिए {hindi} दबाएँ। अंग्रेज़ी के लिए {english} दबाएँ।",
  "The whole website changes to that language.": "पूरी वेबसाइट उसी भाषा में हो जाएगी।",

  // customer: order
  "Tap {button} on the first page.": "पहले पेज पर {button} दबाएँ।",
  "If the shop has areas, it asks {question} Choose your area.": "अगर दुकान में इलाके हैं, तो पहले पूछेगा {question} अपना इलाका चुनें।",
  "Choose the water you want. Tap + and - to set how many cans.": "जो पानी चाहिए वह चुनें। + और - दबाकर कैन की गिनती तय करें।",
  "Write your name and your 10-digit mobile number.": "अपना नाम और 10 अंकों का मोबाइल नंबर लिखें।",
  "Write your address: house number, floor, street or colony or village, and a place near your house.": "अपना पता लिखें: मकान नंबर, मंज़िल, गली या कॉलोनी या गाँव, और घर के पास की कोई जगह।",
  "Choose the time. {early} is already chosen. For another time, tap {other}.": "समय चुनें। {early} पहले से चुना हुआ है। दूसरे समय के लिए {other} दबाएँ।",
  "Check everything. Then tap {button}.": "सब ठीक से देखें। फिर {button} दबाएँ।",
  "You do not need an account to order water.": "पानी मंगवाने के लिए खाता बनाना ज़रूरी नहीं है।",

  // customer: after ordering
  "After you order": "ऑर्डर देने के बाद",
  "Tap {button}. The link of your order comes on your WhatsApp. Keep it safe.": "{button} दबाएँ। आपके ऑर्डर का लिंक आपके व्हाट्सऐप पर आ जाएगा। उसे संभालकर रखें।",
  "To see where your order is, tap {mine} or {see}.": "ऑर्डर कहाँ पहुँचा, यह देखने के लिए {mine} या {see} दबाएँ।",
  "Your order goes in this way: {steps}.": "ऑर्डर इस तरह आगे बढ़ता है: {steps}।",

  // customer: paying
  "Pay for your order": "ऑर्डर के पैसे दें",
  "After you order, the page shows how to pay.": "ऑर्डर देने के बाद पेज पर पैसे देने का तरीका दिखेगा।",
  "Tap the big button {button}. Google Pay, PhonePe or Paytm opens with the amount already filled in.": "बड़ा बटन {button} दबाएँ। Google Pay, PhonePe या Paytm खुल जाएगा। रकम पहले से भरी होगी।",
  "Or tap {button} and scan it from another phone.": "या {button} दबाएँ और दूसरे फ़ोन से स्कैन करें।",
  "After paying, send the payment photo to us on WhatsApp.": "पैसे देने के बाद, पैसे की फ़ोटो हमें WhatsApp पर भेजें।",
  "Cannot send it? Tap {button}. Upload the photo, or write the 12-digit UPI number.": "फ़ोटो नहीं भेज सकते? {button} दबाएँ। फ़ोटो डालें, या 12 अंकों का UPI नंबर लिखें।",
  "The owner checks every payment. After that, your order is confirmed.": "मालिक हर पेमेंट खुद जाँचते हैं। उसके बाद आपका ऑर्डर पक्का हो जाता है।",
  "The owner may allow cash at delivery. Ask the owner.": "मालिक चाहें तो पानी आने पर नकद देने दे सकते हैं। मालिक से पूछें।",

  // customer: prices
  "Prices in different areas": "अलग-अलग इलाकों के दाम",
  "The price can be different in different areas.": "अलग-अलग इलाके में दाम अलग हो सकता है।",
  "Choose your area when you order.": "ऑर्डर देते समय अपना इलाका चुनें।",
  "The price you see after choosing your area is the price you pay.": "इलाका चुनने के बाद जो दाम दिखे, वही आपको देना है।",
  "Your area is not in the list? Call us.": "आपका इलाका सूची में नहीं है? हमें फ़ोन करें।",

  // customer: daily water
  "You need an account for this. See {topic} below.": "इसके लिए खाता चाहिए। नीचे देखें {topic}।",
  "Make an account and log in": "खाता बनाएँ और लॉग इन करें",
  "Log in. Then tap {button}.": "लॉग इन करें। फिर {button} दबाएँ।",
  "Choose your area and how many cans you want every day.": "अपना इलाका चुनें और रोज़ कितनी कैन चाहिए, यह चुनें।",
  "Write your address.": "अपना पता लिखें।",
  "Choose the day to start and the time.": "किस दिन से शुरू करना है और किस समय, यह चुनें।",
  "Send the request. The owner will approve it.": "रिक्वेस्ट भेजें। मालिक उसे मंज़ूर करेंगे।",
  "After that, water comes every day, also on Sundays.": "उसके बाद पानी रोज़ आएगा, रविवार को भी।",
  "You pay for each day's water.": "हर दिन के पानी के पैसे देने होंगे।",
  "Not at home one day? Tap {skip}. To end it, tap {stop}.": "एक दिन घर पर नहीं हैं? {skip} दबाएँ। पूरा बंद करना हो तो {stop} दबाएँ।",

  // customer: account
  "To make an account, tap {button}. Write your name, mobile number and a password. The password must have at least {n} letters or numbers.": "खाता बनाने के लिए {button} दबाएँ। अपना नाम, मोबाइल नंबर और पासवर्ड लिखें। पासवर्ड में कम से कम {n} अक्षर या अंक हों।",
  "To come back, tap {button}. Write your mobile number or username, and your password.": "दोबारा आने पर {button} दबाएँ। अपना मोबाइल नंबर या यूज़रनेम, और पासवर्ड लिखें।",
  "Forgot your password? Call us. We will help you.": "पासवर्ड भूल गए? हमें फ़ोन करें। हम मदद करेंगे।",
  "Your account": "आपका खाता",
  "{button}: see all your orders.": "{button}: अपने सारे ऑर्डर देखें।",
  "{button}: see and manage your daily water.": "{button}: अपना रोज़ का पानी देखें और संभालें।",
  "{button}: save your addresses with the area. The next order is faster.": "{button}: अपने पते इलाके के साथ सेव करें। अगला ऑर्डर जल्दी होगा।",
  "{button}: change your name. The mobile number cannot be changed.": "{button}: अपना नाम बदलें। मोबाइल नंबर नहीं बदल सकता।",
  "Ordered before without an account? Tap {button}.": "पहले बिना खाते के ऑर्डर किया था? {button} दबाएँ।",

  // customer: cancel
  "Cancel an order": "ऑर्डर रद्द करें",
  "Open your order. Tap {button}.": "अपना ऑर्डर खोलें। {button} दबाएँ।",
  "The owner has not approved it yet? Tap {button}.": "मालिक ने अभी मंज़ूर नहीं किया? {button} दबाएँ।",
  "Already approved? Tap {button}. The owner will decide.": "मंज़ूर हो चुका है? {button} दबाएँ। मालिक तय करेंगे।",
  "Already paid? Call us.": "पैसे दे चुके हैं? हमें फ़ोन करें।",

  // admin: home
  "Home screen": "होम स्क्रीन",
  "{button} shows big boxes with numbers.": "{button} पर नंबर वाले बड़े डिब्बे दिखते हैं।",
  "A yellow box means something is waiting for you. Tap it.": "पीला डिब्बा मतलब कोई काम बाकी है। उसे दबाएँ।",
  "The bell shows new orders and new payments.": "घंटी पर नए ऑर्डर और नए पेमेंट दिखते हैं।",
  "At the top you can change the language and tap {button}.": "ऊपर भाषा बदल सकते हैं और {button} दबा सकते हैं।",

  // admin: approve
  "Each card shows the name, amount, cans, time and address.": "हर कार्ड में नाम, रकम, कैन, समय और पता दिखता है।",
  "To say yes, tap the green {button}.": "हाँ कहने के लिए हरा बटन {button} दबाएँ।",
  "To say no, tap the red {button}. Write the reason.": "ना कहने के लिए लाल बटन {button} दबाएँ। कारण लिखें।",
  "Money not received yet? It asks {ask}. Choose {later} or {cash}.": "पैसे अभी नहीं मिले? तब यह पूछेगा {ask}। चुनें {later} या {cash}।",
  "The customer says he has paid? The card shows {button}. First go to {payments}.": "ग्राहक कहता है पैसे दे दिए? कार्ड पर {button} दिखेगा। पहले {payments} में जाएँ।",

  // admin: payments
  "You see the amount in big letters, and the payment photo or the UPI number.": "रकम बड़े अक्षरों में दिखेगी। साथ में पैसे की फ़ोटो या UPI नंबर दिखेगा।",
  "Open your bank or UPI app. Check that the money really came.": "अपना बैंक या UPI ऐप खोलें। देखें कि पैसे सच में आए हैं।",
  "Money came? Tap {received}. Then tap {yes}.": "पैसे आ गए? {received} दबाएँ। फिर {yes} दबाएँ।",
  "Money did not come? Tap {button}. The customer can pay again.": "पैसे नहीं आए? {button} दबाएँ। ग्राहक फिर से पैसे दे सकता है।",
  "Cash taken from the customer? Tap {button} also.": "ग्राहक से नकद लिया? तब भी {button} दबाएँ।",
  "Money returned to the customer? Tap {button}.": "ग्राहक को पैसे लौटाए? {button} दबाएँ।",
  "A payment photo can be fake. Always check your bank app before you tap {button}.": "पैसे की फ़ोटो नकली हो सकती है। {button} दबाने से पहले हमेशा अपना बैंक ऐप देखें।",

  // admin: deliveries
  "See the deliveries": "डिलीवरी देखें",
  "Tap {button} to see what must go today.": "आज क्या पहुँचाना है, यह देखने के लिए {button} दबाएँ।",
  "Tap {button} to see the deliveries of the coming days.": "आने वाले दिनों की डिलीवरी देखने के लिए {button} दबाएँ।",
  "Tick the deliveries you want to give.": "जो डिलीवरी देनी हैं उन पर निशान लगाएँ।",
  "Choose the person. Then tap {button}.": "व्यक्ति चुनें। फिर {button} दबाएँ।",
  "To give it to someone else, tap {button}.": "किसी और को देनी हो तो {button} दबाएँ।",
  "If the person refuses, you get a message. Give it to another person.": "अगर वह मना कर दे, तो आपको सूचना मिलेगी। किसी और को दे दें।",

  // admin: orders, daily water, customers, staff
  "Use the search box or the filters to find an order.": "ऑर्डर ढूँढने के लिए खोजने वाला डिब्बा या छाँटें बटन इस्तेमाल करें।",
  "Tap an order to open it.": "ऑर्डर खोलने के लिए उस पर दबाएँ।",
  "You can change the date and time of the delivery.": "आप डिलीवरी की तारीख और समय बदल सकते हैं।",
  "You can cancel the order. Write the reason.": "आप ऑर्डर रद्द कर सकते हैं। कारण लिखें।",
  "New requests wait here. Tap {approve} to say yes, or {reject} to say no.": "नई रिक्वेस्ट यहाँ रहती हैं। हाँ के लिए {approve} दबाएँ, ना के लिए {reject} दबाएँ।",
  "You can pause or stop a customer's daily water.": "आप किसी ग्राहक का रोज़ का पानी रोक सकते हैं या बंद कर सकते हैं।",
  "The deliveries of the next 7 days are made by the app. You do not need to do anything.": "अगले 7 दिन की डिलीवरी ऐप खुद बना देता है। आपको कुछ नहीं करना।",
  "Tap {button} to see all customers.": "सारे ग्राहक देखने के लिए {button} दबाएँ।",
  "You can turn the login of a customer off or on.": "आप किसी ग्राहक का लॉग इन बंद या चालू कर सकते हैं।",
  "To add a new person, tap {button}.": "नया व्यक्ति जोड़ने के लिए {button} दबाएँ।",
  "Write the name, a small-letter login ID like raju, and a password (at least 4).": "नाम, छोटे अक्षरों वाली लॉग इन आईडी (जैसे raju) और पासवर्ड (कम से कम 4) लिखें।",
  "You can change the details or give a new password.": "आप जानकारी बदल सकते हैं या नया पासवर्ड दे सकते हैं।",
  "To stop a person from logging in, turn the login off.": "किसी को लॉग इन करने से रोकना हो तो उसका लॉग इन बंद करें।",

  // admin: water, areas
  "Add a water type: name, normal price, photo, and on or off.": "नया पानी जोड़ें: नाम, सामान्य दाम, फ़ोटो, और चालू या बंद।",
  "The price for every area is filled with the normal price by itself.": "हर इलाके का दाम अपने-आप सामान्य दाम से भर जाता है।",
  "Change the price only for the areas that are different.": "दाम सिर्फ़ उन्हीं इलाकों का बदलें जहाँ अलग है।",
  "Tap {button} and write the name of the area.": "{button} दबाएँ और इलाके का नाम लिखें।",
  "The price boxes of all water types are filled with the normal price. Change them if needed. Then save.": "सब तरह के पानी के दाम वाले डिब्बे सामान्य दाम से भरे होंगे। ज़रूरत हो तो बदलें। फिर सेव करें।",
  "To change the prices of an area, tap {button} on that area.": "किसी इलाके के दाम बदलने के लिए, उस इलाके पर {button} दबाएँ।",
  "Do not want orders from an area? Open it and remove the tick from {box}. Customers in that area can no longer order.": "किसी इलाके से ऑर्डर नहीं चाहिए? उसे खोलें और {box} से सही का निशान हटा दें। वहाँ के ग्राहक फिर ऑर्डर नहीं कर पाएँगे।",

  // admin: accounts, settings
  "Accounts and summary": "हिसाब और पूरा हाल",
  "Choose the dates. Tap {button}.": "तारीख़ें चुनें। {button} दबाएँ।",
  "To keep it in a file, tap {button}.": "फ़ाइल में रखने के लिए {button} दबाएँ।",
  "{button} shows how the whole business is doing.": "{button} में पूरे काम का हाल दिखता है।",
  "Settings and change history": "सेटिंग और बदलाव का रिकॉर्ड",
  "You can change the business name, phone number, WhatsApp number and UPI ID.": "आप दुकान का नाम, फ़ोन नंबर, WhatsApp नंबर और UPI ID बदल सकते हैं।",
  "You can set how many hours after the order the earliest delivery can be.": "आप तय कर सकते हैं कि ऑर्डर के कितने घंटे बाद सबसे जल्दी डिलीवरी हो सकती है।",
  "You can set how many days ahead customers can order.": "आप तय कर सकते हैं कि ग्राहक कितने दिन आगे तक ऑर्डर कर सकते हैं।",
  "{button} shows who changed what, and when.": "{button} में दिखता है कि किसने क्या बदला, और कब।",

  // employee
  "Write your login ID (small letters, like raju) and your password.": "अपनी लॉग इन आईडी (छोटे अक्षरों में, जैसे raju) और पासवर्ड लिखें।",
  "Forgot your password? Ask the owner.": "पासवर्ड भूल गए? मालिक से पूछें।",
  "{button} shows today's numbers: still to deliver, delivered today, and cans.": "{button} पर आज के नंबर दिखते हैं: अभी देनी हैं, आज दे दीं, और कैन।",
  "The bell shows the new deliveries given to you.": "घंटी पर आपको दी गई नई डिलीवरी दिखती हैं।",
  "Your deliveries": "आपकी डिलीवरी",
  "Each card shows the customer name, address, cans and money to collect.": "हर कार्ड में ग्राहक का नाम, पता, कैन और लेने वाले पैसे दिखते हैं।",
  "Tap {call} to phone the customer. Tap {navigate} to open the map.": "ग्राहक को फ़ोन करने के लिए {call} दबाएँ। नक्शा खोलने के लिए {navigate} दबाएँ।",
  "A new delivery waits for you. Tap {accept} if you will take it.": "नई डिलीवरी आपका इंतज़ार करती है। ले जाना हो तो {accept} दबाएँ।",
  "Cannot go? Tap {reject}. Write the reason. The owner will give it to someone else.": "नहीं जा सकते? {reject} दबाएँ। कारण लिखें। मालिक किसी और को दे देंगे।",
  "At the customer's door": "ग्राहक के दरवाज़े पर",
  "Give the cans to the customer.": "ग्राहक को कैन दें।",
  "It asks if you gave the cans. Tap {button}.": "यह पूछेगा कि कैन दे दीं क्या। {button} दबाएँ।",
  Money: "पैसे",
  "The card says {paid}? Do not take any money.": "कार्ड पर लिखा है {paid}? तो कोई पैसे न लें।",
  "The card shows money to collect? First ask the owner. Then take the money.": "कार्ड पर लेने वाले पैसे दिखते हैं? पहले मालिक से पूछें। फिर पैसे लें।",
  "Never take money if you are not sure. Call the owner.": "पक्का न हो तो पैसे न लें। मालिक को फ़ोन करें।",
  "Finished work": "पूरा किया हुआ काम",
  "{button}: the deliveries you have finished.": "{button}: जो डिलीवरी आपने पूरी कर दीं।",
  "{button}: the deliveries you said no to.": "{button}: जिन डिलीवरी के लिए आपने मना किया।",
  "{button}: money of the orders you delivered and the ones still pending, for any day. Also your cans for 7 and 30 days.": "{button}: किसी भी दिन की दी हुई और बाकी डिलीवरी की रकम। साथ में 7 और 30 दिन की कैन।",
  "Your profile and password": "आपकी प्रोफ़ाइल और पासवर्ड",
  "To change your password, write your old password, then the new password, then the new password again.": "पासवर्ड बदलने के लिए पहले पुराना पासवर्ड लिखें, फिर नया पासवर्ड, फिर नया पासवर्ड दोबारा।",
  "Also write the vehicle (Auto or Scooty), how many cans it can carry, and the duty time.": "गाड़ी (ऑटो या स्कूटी), कितनी कैन ले जा सकती है और ड्यूटी का समय भी लिखें।",
  "Customers see the owner's number, not the delivery person's own number.": "ग्राहक को मालिक का नंबर दिखता है, डिलीवरी वाले का अपना नंबर नहीं।",
  "The best person is already chosen for you. It looks at the number of cans, the time and the vehicle.": "सबसे अच्छा व्यक्ति पहले से चुना हुआ है। यह कैन की गिनती, समय और गाड़ी देखकर चुनता है।",
  "A list shows who should deliver. The best person is chosen already. You can change it.": "एक सूची दिखती है कि कौन डिलीवरी करे। सबसे अच्छा व्यक्ति पहले से चुना है। आप बदल सकते हैं।",
};
