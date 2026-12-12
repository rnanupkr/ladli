import { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  BarChart3, CalendarCheck, CheckCircle2, ClipboardCheck, CreditCard, DoorOpen, Droplets, Home, IndianRupee, Languages, LogIn,
  Map, MapPin, MessageCircle, Package, Phone, Repeat, Settings, ShoppingBag, Truck, User, UserCheck, UserPlus, Users, XCircle, ChevronDown, Zap,
} from "lucide-react";
import { PageHeader } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useConfig } from "../../context/ConfigContext";
import { useT } from "../../i18n";

/*
 * Help pages. Every line is written with t("...") so the Hindi dictionary (i18n/hi/help.ts) and the coverage test can see it.
 * Button / menu names are inserted with q("Name") so they are always spelled exactly like on the real screen (and in Hindi too).
 */

type TopicData = { icon: ReactNode; title: string; steps: string[]; tip?: string };

const waLink = (n: string) => `https://wa.me/${n.replace(/\D/g, "").replace(/^(\d{10})$/, "91$1")}`;
const IC = 22;

function Topic({ icon, title, steps, tip }: TopicData) {
  const { t } = useT();
  return (
    <details className="card group overflow-hidden">
      <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-3 px-4 py-3 text-lg font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">{icon}</span>
        <span className="min-w-0 flex-1">{title}</span>
        <ChevronDown size={22} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-slate-100 px-4 py-4">
        <ol className="space-y-3">
          {steps.map((s, i) => (
            <li key={i} className="flex gap-3 text-base leading-relaxed text-slate-800">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">{i + 1}</span>
              <span className="min-w-0 flex-1">{s}</span>
            </li>
          ))}
        </ol>
        {tip && (
          <p className="mt-4 rounded-xl bg-amber-50 p-3 text-base text-amber-900"><b>{t("Tip")}:</b> {tip}</p>
        )}
      </div>
    </details>
  );
}

function ContactCard() {
  const { t } = useT();
  const { settings } = useConfig();
  if (!settings.contact_number && !settings.whatsapp_number) return null;
  return (
    <div className="card space-y-3 p-4">
      <h2 className="text-lg font-bold">{t("Still need help?")}</h2>
      <p className="text-base text-slate-600">{t("Call us or send a WhatsApp message. We will help you.")}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {settings.contact_number && (
          <a className="btn-primary btn-lg" href={`tel:${settings.contact_number}`}><Phone size={20} /> {t("Call")} {settings.contact_number}</a>
        )}
        {settings.whatsapp_number && (
          <a className="btn-lg flex items-center justify-center gap-2 rounded-xl bg-emerald-600 font-semibold text-white" href={waLink(settings.whatsapp_number)} target="_blank" rel="noreferrer">
            <MessageCircle size={20} /> {t("Chat on WhatsApp")}
          </a>
        )}
      </div>
    </div>
  );
}

function HelpBody({ title, subtitle, intro, topics, top }: { title: string; subtitle: string; intro?: string; topics: TopicData[]; top?: ReactNode }) {
  return (
    <div className="space-y-3">
      <PageHeader title={title} subtitle={subtitle} />
      {top}
      {intro && <p className="text-base text-slate-700">{intro}</p>}
      {topics.map((tp, i) => <Topic key={i} {...tp} />)}
      <ContactCard />
    </div>
  );
}

/* ---------------------------------------------------------------- customer */
function useCustomerTopics(): TopicData[] {
  const { t } = useT();
  const { settings } = useConfig();
  const q = (s: string) => `“${t(s)}”`;
  return [
    {
      icon: <Languages size={IC} />, title: t("Change the language"),
      steps: [
        t("Look at the very top of the page."),
        t("Tap {hindi} for Hindi or {english} for English.", { hindi: "हिंदी", english: "English" }),
        t("The whole website changes to that language."),
      ],
    },
    {
      icon: <Droplets size={IC} />, title: t("Order water"),
      steps: [
        t("Tap {button} on the first page.", { button: q("Order water") }),
        t("If the shop has areas, it asks {question} Choose your area.", { question: q("Which area do you live in?") }),
        t("Choose the water you want. Tap + and - to set how many cans."),
        t("Write your name and your 10-digit mobile number."),
        t("Write your address: house number, floor, street or colony or village, and a place near your house."),
        t("Choose the time. {early} is already chosen. For another time, tap {other}.", { early: q("As early as possible"), other: q("Choose another day and time") }),
        t("Check everything. Then tap {button}.", { button: q("Confirm order") }),
      ],
      tip: t("You do not need an account to order water."),
    },
    {
      icon: <Package size={IC} />, title: t("After you order"),
      steps: [
        t("Tap {button}. The link of your order comes on your WhatsApp. Keep it safe.", { button: q("Send link to my WhatsApp") }),
        t("To see where your order is, tap {mine} or {see}.", { mine: q("My order"), see: q("See my order") }),
        t("Your order goes in this way: {steps}.", { steps: `${t("Order placed")} → ${t("Approved")} → ${t("On the way")} → ${t("Delivered")}` }),
      ],
    },
    {
      icon: <IndianRupee size={IC} />, title: t("Pay for your order"),
      steps: [
        t("After you order, the page shows how to pay."),
        t("Tap the big button {button}. Google Pay, PhonePe or Paytm opens with the amount already filled in.", { button: q("Pay {amount} now").replace("{amount}", "₹250") }),
        t("Or tap {button} and scan it from another phone.", { button: q("Show QR code (to pay from another phone)") }),
        t("After paying, send the payment photo to us on WhatsApp."),
        t("Cannot send it? Tap {button}. Upload the photo, or write the 12-digit UPI number.", { button: q("Other ways to tell us you paid") }),
        t("The owner checks every payment. After that, your order is confirmed."),
      ],
      tip: t("The owner may allow cash at delivery. Ask the owner."),
    },
    {
      icon: <MapPin size={IC} />, title: t("Prices in different areas"),
      steps: [
        t("The price can be different in different areas."),
        t("Choose your area when you order."),
        t("The price you see after choosing your area is the price you pay."),
      ],
      tip: t("Your area is not in the list? Call us."),
    },
    {
      icon: <Repeat size={IC} />, title: t("Water every day"),
      steps: [
        t("You need an account for this. See {topic} below.", { topic: q("Make an account and log in") }),
        t("Log in. Then tap {button}.", { button: q("Water every day") }),
        t("Choose your area and how many cans you want every day."),
        t("Write your address."),
        t("Choose the day to start and the time."),
        t("Send the request. The owner will approve it."),
        t("After that, water comes every day, also on Sundays."),
        t("You pay for each day's water."),
        t("Not at home one day? Tap {skip}. To end it, tap {stop}.", { skip: q("Skip a day"), stop: q("Stop daily water") }),
      ],
    },
    {
      icon: <UserPlus size={IC} />, title: t("Make an account and log in"),
      steps: [
        t("To make an account, tap {button}. Write your name, mobile number and a password. The password must have at least {n} letters or numbers.", { button: q("Make account"), n: settings.customer_password_min_length ?? 8 }),
        t("To come back, tap {button}. Write your mobile number or username, and your password.", { button: q("Log in") }),
        t("Forgot your password? Call us. We will help you."),
      ],
    },
    {
      icon: <User size={IC} />, title: t("Your account"),
      steps: [
        t("{button}: see all your orders.", { button: q("My orders") }),
        t("{button}: see and manage your daily water.", { button: q("Daily water") }),
        t("{button}: save your addresses with the area. The next order is faster.", { button: q("My addresses") }),
        t("{button}: change your name. The mobile number cannot be changed.", { button: q("My details") }),
        t("Ordered before without an account? Tap {button}.", { button: q("Bring my old orders here") }),
      ],
    },
    {
      icon: <XCircle size={IC} />, title: t("Cancel an order"),
      steps: [
        t("Open your order. Tap {button}.", { button: q("My order") }),
        t("The owner has not approved it yet? Tap {button}.", { button: q("Cancel order") }),
        t("Already approved? Tap {button}. The owner will decide.", { button: q("Ask to cancel") }),
      ],
      tip: t("Already paid? Call us."),
    },
  ];
}

function CustomerTopics({ top, title }: { top?: ReactNode; title?: string }) {
  const { t } = useT();
  const topics = useCustomerTopics();
  return <HelpBody title={title || "Help"} subtitle="Tap a topic to see how to do it." intro={t("Here you can learn how to order water and how to pay.")} topics={topics} top={top} />;
}

/* ------------------------------------------------------------------- admin */
function useAdminTopics(): TopicData[] {
  const { t } = useT();
  const q = (s: string) => `“${t(s)}”`;
  return [
    {
      icon: <Home size={IC} />, title: t("Home screen"),
      steps: [
        t("{button} shows big boxes with numbers.", { button: q("Home") }),
        t("A yellow box means something is waiting for you. Tap it."),
        t("The bell shows new orders and new payments."),
        t("At the top you can change the language and tap {button}.", { button: q("Log out") }),
      ],
    },
    {
      icon: <ClipboardCheck size={IC} />, title: t("New orders to approve"),
      steps: [
        t("Tap {button}.", { button: q("New orders to approve") }),
        t("Each card shows the name, amount, cans, time and address."),
        t("To say yes, tap the green {button}.", { button: q("Approve order") }),
        t("A list shows who should deliver. The best person is chosen already. You can change it."),
        t("To say no, tap the red {button}. Write the reason.", { button: q("Reject order") }),
        t("Money not received yet? It asks {ask}. Choose {later} or {cash}.", { ask: q("Approve without money"), later: q("Customer will pay later"), cash: q("Customer pays cash at delivery") }),
        t("The customer says he has paid? The card shows {button}. First go to {payments}.", { button: q("Check money first"), payments: q("Check payments") }),
      ],
    },
    {
      icon: <CreditCard size={IC} />, title: t("Check payments"),
      steps: [
        t("Tap {button}.", { button: q("Check payments") }),
        t("You see the amount in big letters, and the payment photo or the UPI number."),
        t("Open your bank or UPI app. Check that the money really came."),
        t("Money came? Tap {received}. Then tap {yes}.", { received: q("Money received"), yes: q("Yes, money received") }),
        t("Money did not come? Tap {button}. The customer can pay again.", { button: q("Money not received") }),
        t("Cash taken from the customer? Tap {button} also.", { button: q("Money received") }),
        t("Money returned to the customer? Tap {button}.", { button: q("Money given back") }),
      ],
      tip: t("A payment photo can be fake. Always check your bank app before you tap {button}.", { button: q("Yes, money received") }),
    },
    {
      icon: <Truck size={IC} />, title: t("See the deliveries"),
      steps: [
        t("Tap {button} to see what must go today.", { button: q("Today's deliveries") }),
        t("Tap {button} to see the deliveries of the coming days.", { button: q("Upcoming deliveries") }),
      ],
    },
    {
      icon: <UserCheck size={IC} />, title: t("Give deliveries to staff"),
      steps: [
        t("Tap {button}.", { button: q("Give deliveries to staff") }),
        t("Tick the deliveries you want to give."),
        t("Tap {button}.", { button: q("Give to delivery person") }),
        t("The best person is already chosen for you. It looks at the number of cans, the time and the vehicle."),
        t("Choose the person. Then tap {button}.", { button: q("Give to this person") }),
        t("To give it to someone else, tap {button}.", { button: q("Change person") }),
        t("If the person refuses, you get a message. Give it to another person."),
      ],
    },
    {
      icon: <ShoppingBag size={IC} />, title: t("All orders"),
      steps: [
        t("Tap {button}.", { button: q("All orders") }),
        t("Use the search box or the filters to find an order."),
        t("Tap an order to open it."),
        t("You can change the date and time of the delivery."),
        t("You can cancel the order. Write the reason."),
      ],
    },
    {
      icon: <Repeat size={IC} />, title: t("Daily water customers"),
      steps: [
        t("Tap {button}.", { button: q("Daily water customers") }),
        t("New requests wait here. Tap {approve} to say yes, or {reject} to say no.", { approve: q("Approve daily water"), reject: q("Reject order") }),
        t("You can pause or stop a customer's daily water."),
        t("The deliveries of the next 7 days are made by the app. You do not need to do anything."),
      ],
    },
    {
      icon: <User size={IC} />, title: t("Customers"),
      steps: [
        t("Tap {button} to see all customers.", { button: q("Customers") }),
        t("You can turn the login of a customer off or on."),
      ],
    },
    {
      icon: <Zap size={IC} />, title: t("Instant order"),
      steps: [
        t("Tap {button}. Use it when a customer phones you.", { button: q("Instant order") }),
        t("Type the name of the customer and tap the right one. For a new person, tap {button}.", { button: q("Add new customer") }),
        t("Write how many cans of each water. The price of the customer's region is filled in. You can change it for this order only."),
        t("The day is today. Choose a later day if the order is for the future."),
        t("Choose how the customer pays: cash on delivery, UPI on delivery, or already paid."),
        t("Choose who will deliver, or leave it and give it later. Then tap {button}.", { button: q("Take order") }),
        t("The order is approved at once. The delivery person sees whether to take cash or UPI."),
        t("{button} is the list of your saved customers. Each one has a region, and the region decides the price.", { button: q("Instant-order customers") }),
      ],
    },
    {
      icon: <Users size={IC} />, title: t("Delivery staff"),
      steps: [
        t("Tap {button}.", { button: q("Delivery staff") }),
        t("To add a new person, tap {button}.", { button: q("Add person") }),
        t("Write the name, a small-letter login ID like raju, and a password (at least 4)."),
        t("Also write the vehicle (Auto or Scooty), how many cans it can carry, and the duty time."),
        t("Customers see the owner's number, not the delivery person's own number."),
        t("You can change the details or give a new password."),
        t("To stop a person from logging in, turn the login off."),
      ],
    },
    {
      icon: <CalendarCheck size={IC} />, title: t("Staff attendance"),
      steps: [
        t("Tap {button}. Everyone is shown as present.", { button: q("Staff attendance") }),
        t("For each person tap {present}, {half} or {absent}.", { present: q("Present"), half: q("Half day"), absent: q("Absent") }),
        t("If someone came late, tap {button} and write the time. The app tells how late he is. You choose full day or half day.", { button: q("Came at") }),
        t("Tap {button} at the bottom.", { button: q("Save attendance") }),
        t("To change an old day, choose that date. The app asks you two times before it saves."),
        t("To write a leave, open {tab} and write the person, the days and the reason.", { tab: q("Leaves") }),
        t("Holidays and weekly off days are set in {tab}. They are paid.", { tab: q("Days off") }),
        t("To see who came on one day, open {tab}. To see one person, open {person}.", { tab: q("Who came"), person: q("One person") }),
      ],
    },
    {
      icon: <IndianRupee size={IC} />, title: t("Staff salary"),
      steps: [
        t("Tap {button}. Choose the month.", { button: q("Staff salary") }),
        t("You see how much each person must get. Absent days are cut and half days count half."),
        t("After you pay, tap {button}. Choose cash, UPI or bank.", { button: q("Mark paid") }),
        t("A person who is already paid cannot be paid again for the same month."),
        t("Paid by mistake? Tap {button}. The app asks you two times.", { button: q("Undo") }),
        t("The salary of a person is seen only here. It is not shown when you give deliveries."),
      ],
    },
    {
      icon: <Droplets size={IC} />, title: t("Water and prices"),
      steps: [
        t("Tap {button}.", { button: q("Water and prices") }),
        t("Add a water type: name, normal price, photo, and on or off."),
        t("The price for every area is filled with the normal price by itself."),
        t("Change the price only for the areas that are different."),
      ],
    },
    {
      icon: <Map size={IC} />, title: t("Areas and their prices"),
      steps: [
        t("Tap {button}.", { button: q("Areas and their prices") }),
        t("Tap {button} and write the name of the area.", { button: q("Add area") }),
        t("The price boxes of all water types are filled with the normal price. Change them if needed. Then save."),
        t("To change the prices of an area, tap {button} on that area.", { button: q("Change name or prices") }),
        t("Do not want orders from an area? Open it and remove the tick from {box}. Customers in that area can no longer order.", { box: q("We deliver to this area now") }),
      ],
    },
    {
      icon: <BarChart3 size={IC} />, title: t("Accounts and summary"),
      steps: [
        t("Tap {button}.", { button: q("Accounts") }),
        t("Choose the dates. Tap {button}.", { button: q("Show report") }),
        t("To keep it in a file, tap {button}.", { button: q("Download (Excel)") }),
        t("{button} shows how the whole business is doing.", { button: q("Full summary") }),
      ],
    },
    {
      icon: <Settings size={IC} />, title: t("Settings and change history"),
      steps: [
        t("Tap {button}.", { button: q("Settings") }),
        t("You can change the business name, phone number, WhatsApp number and UPI ID."),
        t("You can set how many hours after the order the earliest delivery can be."),
        t("You can set how many days ahead customers can order."),
        t("{button} shows who changed what, and when.", { button: q("Change history") }),
      ],
    },
  ];
}

/* ---------------------------------------------------------------- employee */
function useEmployeeTopics(): TopicData[] {
  const { t } = useT();
  const q = (s: string) => `“${t(s)}”`;
  return [
    {
      icon: <LogIn size={IC} />, title: t("Log in"),
      steps: [
        t("Tap {button}.", { button: q("Staff login") }),
        t("Write your login ID (small letters, like raju) and your password."),
        t("Forgot your password? Ask the owner."),
      ],
    },
    {
      icon: <Home size={IC} />, title: t("Home screen"),
      steps: [
        t("{button} shows today's numbers: still to deliver, delivered today, and cans.", { button: q("Home") }),
        t("The bell shows the new deliveries given to you."),
      ],
    },
    {
      icon: <Truck size={IC} />, title: t("Your deliveries"),
      steps: [
        t("Tap {button}.", { button: q("My deliveries") }),
        t("Each card shows the customer name, address, cans and money to collect."),
        t("Tap {call} to phone the customer. Tap {navigate} to open the map.", { call: q("Call"), navigate: q("Navigate") }),
        t("A new delivery waits for you. Tap {accept} if you will take it.", { accept: q("Accept") }),
        t("Cannot go? Tap {reject}. Write the reason. The owner will give it to someone else.", { reject: q("Reject") }),
      ],
    },
    {
      icon: <DoorOpen size={IC} />, title: t("At the customer's door"),
      steps: [
        t("Give the cans to the customer."),
        t("Tap {button}.", { button: q("Mark delivered") }),
        t("It asks if you gave the cans. Tap {button}.", { button: q("Yes, delivered") }),
      ],
    },
    {
      icon: <IndianRupee size={IC} />, title: t("Money"),
      steps: [
        t("The card says {paid}? Do not take any money.", { paid: q("Paid - do not take money") }),
        t("The card shows money to collect? First ask the owner. Then take the money."),
      ],
      tip: t("Never take money if you are not sure. Call the owner."),
    },
    {
      icon: <CheckCircle2 size={IC} />, title: t("Finished work"),
      steps: [
        t("{button}: the deliveries you have finished.", { button: q("Completed") }),
        t("{button}: the deliveries you said no to.", { button: q("Ones I refused") }),
        t("{button}: money of the orders you delivered and the ones still pending, for any day. Also your cans for 7 and 30 days.", { button: q("My work") }),
      ],
    },
    {
      icon: <User size={IC} />, title: t("Your profile and password"),
      steps: [
        t("Tap {button}.", { button: q("Profile") }),
        t("To change your password, write your old password, then the new password, then the new password again."),
        t("Tap {button}.", { button: q("Change password") }),
      ],
    },
  ];
}

/* -------------------------------------------------------------------- pages */
function BigLink({ to, label }: { to: string; label: string }) {
  return <Link to={to} className="btn-primary btn-lg w-full text-lg">{label}</Link>;
}

export function PublicHelp() {
  const { user } = useAuth();
  const { t } = useT();
  const role = user?.role;
  const top = role === "admin"
    ? <BigLink to="/admin/help" label={t("Open help for the owner (admin)")} />
    : role === "employee"
      ? <BigLink to="/employee/help" label={t("Open help for delivery staff")} />
      : null;
  return (
    <div className="mx-auto max-w-3xl px-3 py-5 sm:px-4 sm:py-8">
      <CustomerTopics top={top} />
    </div>
  );
}

export function CustomerHelp() {
  return <CustomerTopics />;
}

export function AdminHelp() {
  const { t } = useT();
  const topics = useAdminTopics();
  return <HelpBody title="Help for the owner" subtitle="Tap a topic to see how to do it." intro={t("This is how to run the shop with this app.")} topics={topics} />;
}

export function EmployeeHelp() {
  const { t } = useT();
  const topics = useEmployeeTopics();
  return <HelpBody title="Help for delivery staff" subtitle="Tap a topic to see how to do it." intro={t("This is how to do your delivery work with this app.")} topics={topics} />;
}
