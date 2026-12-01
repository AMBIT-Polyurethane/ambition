/**
 * "How To Use A.I." — short walkthrough videos of the AMBIT Intelligence app, for AMBIT employees only.
 * The videos live in the private "academy" storage bucket under how-to/<slug>.mp4 (admins upload or replace
 * them on each video's page); the covers (<slug>.jpg) and first frames (<slug>-poster.jpg) are in public/howto/. chapters: where each step starts (seconds).
 * roles: the job roles a video is meant for (shown first under "For you").
 */
export type HowToVideo = {
  n: number;
  slug: string;
  title: string;
  who: string;
  roles: string[];
  blurb: string;
  seconds: number;
  chapters: { t: number; label: string }[];
  /** Leadership only: admins see it; everyone else never does. */
  adminOnly?: boolean;
};

export const HOWTO_FOLDER = "how-to";
export const howtoPath = (slug: string) => `${HOWTO_FOLDER}/${slug}.mp4`;
/** The video's first frame (its title card), shown in the player before it starts. */
export const howtoPoster = (slug: string) => `/howto/${slug}-poster.jpg`;
/** The cover on the video list (title plus a screen from the video). */
export const howtoThumb = (slug: string) => `/howto/${slug}.jpg`;
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export const HOWTO: HowToVideo[] = [
  {
    "n": 1,
    "slug": "loads-and-duplicates",
    "title": "Receiving: Loads and Duplicate Reports",
    "who": "Warehouse managers and admins",
    "roles": [
      "warehouse",
      "admin"
    ],
    "blurb": "Shuttle loads vs. real duplicate reports, the new same-BOL warning, and how to cancel or fix a duplicate.",
    "seconds": 165,
    "chapters": [
      {
        "t": 3.6,
        "label": "What this covers"
      },
      {
        "t": 13.2,
        "label": "Shuttle loads"
      },
      {
        "t": 38.0,
        "label": "A real duplicate"
      },
      {
        "t": 56.2,
        "label": "What went wrong"
      },
      {
        "t": 70.5,
        "label": "New: same-BOL check"
      },
      {
        "t": 78.2,
        "label": "The yellow box"
      },
      {
        "t": 88.4,
        "label": "Same truck?"
      },
      {
        "t": 92.2,
        "label": "A new load?"
      },
      {
        "t": 102.3,
        "label": "Approvers"
      },
      {
        "t": 113.9,
        "label": "Cancel a duplicate"
      },
      {
        "t": 124.7,
        "label": "Already approved?"
      },
      {
        "t": 148.3,
        "label": "Remember"
      }
    ]
  },
  {
    "n": 2,
    "slug": "receive-inventory",
    "title": "How to Receive Inventory",
    "who": "Warehouse managers",
    "roles": [
      "warehouse",
      "admin"
    ],
    "blurb": "Snap the BOL, check every line, send it for approval, and see it land in stock.",
    "seconds": 123,
    "chapters": [
      {
        "t": 3.6,
        "label": "Open Inventory"
      },
      {
        "t": 9.3,
        "label": "Tap Receiving"
      },
      {
        "t": 22.0,
        "label": "Snap the BOL"
      },
      {
        "t": 27.0,
        "label": "The app reads it"
      },
      {
        "t": 40.0,
        "label": "Check the top"
      },
      {
        "t": 42.6,
        "label": "Check every line"
      },
      {
        "t": 50.9,
        "label": "Short or damaged?"
      },
      {
        "t": 64.9,
        "label": "Lines marked Check"
      },
      {
        "t": 73.2,
        "label": "Send for approval"
      },
      {
        "t": 77.5,
        "label": "Waiting for an admin"
      },
      {
        "t": 83.6,
        "label": "Admins: approve it"
      },
      {
        "t": 95.5,
        "label": "It's in stock"
      },
      {
        "t": 102.4,
        "label": "Two rules"
      }
    ]
  },
  {
    "n": 3,
    "slug": "see-stock",
    "title": "How to See What's in Stock",
    "who": "Warehouse managers, CRMs and sales reps",
    "roles": [
      "warehouse",
      "crm",
      "sales_rep",
      "admin"
    ],
    "blurb": "In stock, reserved and available, searching and filtering, and updating an item.",
    "seconds": 90,
    "chapters": [
      {
        "t": 3.6,
        "label": "Open Inventory"
      },
      {
        "t": 9.4,
        "label": "The Dashboard"
      },
      {
        "t": 15.5,
        "label": "Tap Stock"
      },
      {
        "t": 18.5,
        "label": "Your location"
      },
      {
        "t": 29.6,
        "label": "Three numbers"
      },
      {
        "t": 39.2,
        "label": "Search"
      },
      {
        "t": 44.1,
        "label": "Pick a group"
      },
      {
        "t": 48.7,
        "label": "Reorder and Reserved"
      },
      {
        "t": 55.7,
        "label": "Update an item"
      },
      {
        "t": 69.2,
        "label": "Sales reps: the order screen"
      },
      {
        "t": 80.9,
        "label": "Always in sync"
      }
    ]
  },
  {
    "n": 4,
    "slug": "enter-an-order",
    "title": "How to Enter an Order",
    "who": "Sales reps and CRMs",
    "roles": [
      "sales_rep",
      "crm",
      "admin"
    ],
    "blurb": "Pick the location and customer, add items, the required sales rep, delivery, approval and send.",
    "seconds": 101,
    "chapters": [
      {
        "t": 3.6,
        "label": "Tap Order"
      },
      {
        "t": 7.8,
        "label": "Pick the location"
      },
      {
        "t": 16.0,
        "label": "Pick the customer"
      },
      {
        "t": 25.0,
        "label": "Find the items"
      },
      {
        "t": 33.5,
        "label": "Add and set quantities"
      },
      {
        "t": 38.4,
        "label": "Keep adding"
      },
      {
        "t": 44.0,
        "label": "Tap Review"
      },
      {
        "t": 46.5,
        "label": "Sales rep: required"
      },
      {
        "t": 60.3,
        "label": "Save it for next time"
      },
      {
        "t": 66.0,
        "label": "Delivery and PO"
      },
      {
        "t": 73.7,
        "label": "Notes"
      },
      {
        "t": 78.3,
        "label": "Customer approval"
      },
      {
        "t": 87.0,
        "label": "Send it"
      },
      {
        "t": 93.0,
        "label": "Follow it"
      }
    ]
  },
  {
    "n": 5,
    "slug": "close-out-an-order",
    "title": "How to Close Out an Order",
    "who": "Warehouse managers",
    "roles": [
      "warehouse",
      "admin"
    ],
    "blurb": "Find today's order, check payment alerts, snap the signed BOL and mark it picked up or delivered.",
    "seconds": 57,
    "chapters": [
      {
        "t": 3.6,
        "label": "Open the Order desk"
      },
      {
        "t": 11.2,
        "label": "Find the order"
      },
      {
        "t": 19.7,
        "label": "Check what's loading"
      },
      {
        "t": 25.5,
        "label": "Watch for payment alerts"
      },
      {
        "t": 36.0,
        "label": "Snap the signed BOL"
      },
      {
        "t": 41.8,
        "label": "Mark it done"
      },
      {
        "t": 47.0,
        "label": "Done"
      }
    ]
  },
  {
    "n": 6,
    "slug": "order-desk",
    "title": "Order Desk: Sales Order #, Prices and Scheduling",
    "who": "CRMs",
    "roles": [
      "crm",
      "admin"
    ],
    "blurb": "Sales Order and Invoice numbers, item prices, credit release, scheduling, and fixing the sales rep.",
    "seconds": 86,
    "chapters": [
      {
        "t": 3.6,
        "label": "The Order desk"
      },
      {
        "t": 15.5,
        "label": "Orders waiting on you"
      },
      {
        "t": 20.5,
        "label": "Check the order"
      },
      {
        "t": 24.3,
        "label": "Sales Order # and Invoice #"
      },
      {
        "t": 28.7,
        "label": "Prices from the invoice"
      },
      {
        "t": 42.8,
        "label": "Save"
      },
      {
        "t": 47.0,
        "label": "Accounting releases it"
      },
      {
        "t": 57.2,
        "label": "Set the date"
      },
      {
        "t": 67.4,
        "label": "Scheduled"
      },
      {
        "t": 75.6,
        "label": "Wrong sales rep?"
      }
    ]
  },
  {
    "n": 7,
    "slug": "transfers",
    "title": "How to Transfer Stock to Another Location",
    "who": "Warehouse managers",
    "roles": [
      "warehouse",
      "admin"
    ],
    "blurb": "Send stock to another AMBIT location and receive it at the other end.",
    "seconds": 56,
    "chapters": [
      {
        "t": 3.6,
        "label": "Open Transfers"
      },
      {
        "t": 9.1,
        "label": "Send stock"
      },
      {
        "t": 11.1,
        "label": "Where it's going"
      },
      {
        "t": 18.0,
        "label": "What's going"
      },
      {
        "t": 26.3,
        "label": "Send it"
      },
      {
        "t": 33.0,
        "label": "On the road"
      },
      {
        "t": 36.3,
        "label": "Receiving end"
      },
      {
        "t": 42.4,
        "label": "Check and send"
      },
      {
        "t": 48.6,
        "label": "Done"
      }
    ]
  },
  {
    "n": 8,
    "slug": "team-chat",
    "title": "How to Use Team Chat",
    "who": "All AMBIT employees",
    "roles": [
      "admin",
      "crm",
      "sales_rep",
      "tech",
      "warehouse",
      "accounting"
    ],
    "blurb": "Messages, @mentions and to-dos, reactions, the mic and Catch me up, order boards, and phone notifications.",
    "seconds": 78,
    "chapters": [
      {
        "t": 3.6,
        "label": "Open Chat"
      },
      {
        "t": 10.1,
        "label": "Your conversations"
      },
      {
        "t": 16.1,
        "label": "Message someone"
      },
      {
        "t": 21.9,
        "label": "Tag someone"
      },
      {
        "t": 28.3,
        "label": "Send it"
      },
      {
        "t": 33.7,
        "label": "React"
      },
      {
        "t": 38.7,
        "label": "Talk instead of typing"
      },
      {
        "t": 48.1,
        "label": "Catch me up"
      },
      {
        "t": 53.8,
        "label": "Order boards"
      },
      {
        "t": 61.1,
        "label": "My to-dos"
      },
      {
        "t": 66.4,
        "label": "Phone notifications"
      }
    ]
  },
  {
    "n": 9,
    "slug": "my-calls",
    "title": "My Calls: Win-Back and Cold Leads",
    "who": "Sales reps",
    "roles": [
      "sales_rep",
      "admin"
    ],
    "blurb": "Win-back and cold-lead lists: who to call first, logging each call with one tap, call-backs, and sending interested leads to the pipeline.",
    "seconds": 103,
    "chapters": [
      {
        "t": 3.6,
        "label": "Open My calls"
      },
      {
        "t": 12.3,
        "label": "Your progress"
      },
      {
        "t": 18.4,
        "label": "Three lists"
      },
      {
        "t": 29.6,
        "label": "Win-back: call A first"
      },
      {
        "t": 39.0,
        "label": "One tap after each call"
      },
      {
        "t": 45.1,
        "label": "Talked"
      },
      {
        "t": 55.8,
        "label": "Call back on a day"
      },
      {
        "t": 65.3,
        "label": "Cold leads"
      },
      {
        "t": 74.5,
        "label": "Interested"
      },
      {
        "t": 83.9,
        "label": "One call at a time"
      },
      {
        "t": 92.7,
        "label": "Every call counts"
      }
    ]
  },
  {
    "n": 10,
    "slug": "sales-hub",
    "title": "Your Sales Hub",
    "who": "Sales reps",
    "roles": [
      "sales_rep",
      "admin"
    ],
    "blurb": "Your book of customers on one screen: the AI briefing, alerts, follow-ups, each customer's health, and logging calls and visits.",
    "seconds": 130,
    "chapters": [
      {
        "t": 3.6,
        "label": "Open your sales hub"
      },
      {
        "t": 14.6,
        "label": "The numbers at the top"
      },
      {
        "t": 28.4,
        "label": "Today's briefing"
      },
      {
        "t": 44.2,
        "label": "Alerts"
      },
      {
        "t": 55.9,
        "label": "Follow-ups"
      },
      {
        "t": 65.2,
        "label": "Every customer's health"
      },
      {
        "t": 83.6,
        "label": "Open a customer"
      },
      {
        "t": 93.8,
        "label": "The AI read"
      },
      {
        "t": 102.8,
        "label": "Log every call and visit"
      },
      {
        "t": 115.3,
        "label": "Estimate or order"
      },
      {
        "t": 121.0,
        "label": "Start every day here"
      }
    ]
  },
  {
    "n": 11,
    "slug": "new-customer-pipeline",
    "title": "The New-Customer Pipeline",
    "who": "Sales reps",
    "roles": [
      "sales_rep",
      "admin"
    ],
    "blurb": "Track every new customer from first conversation to second order: add a lead, move it through the stages, link the account, and send the credit app.",
    "seconds": 111,
    "chapters": [
      {
        "t": 3.6,
        "label": "Open the pipeline"
      },
      {
        "t": 14.1,
        "label": "Six stages"
      },
      {
        "t": 30.6,
        "label": "Add a lead"
      },
      {
        "t": 47.5,
        "label": "Move a card"
      },
      {
        "t": 54.3,
        "label": "Cards that sit"
      },
      {
        "t": 64.5,
        "label": "Link their account"
      },
      {
        "t": 74.8,
        "label": "Lost"
      },
      {
        "t": 85.6,
        "label": "Sending the credit app"
      },
      {
        "t": 99.4,
        "label": "The second order"
      }
    ]
  },
  {
    "n": 12,
    "slug": "price-request-or-estimate",
    "title": "Price Request or Estimate: Which One and When",
    "who": "Sales reps and CRMs",
    "roles": [
      "sales_rep",
      "crm",
      "admin"
    ],
    "blurb": "When to ask for a new standing price and when to send an estimate, and how to do each one, start to finish.",
    "seconds": 119,
    "chapters": [
      {
        "t": 3.6,
        "label": "Two ways to give a price"
      },
      {
        "t": 11.2,
        "label": "Price request: a new price"
      },
      {
        "t": 21.2,
        "label": "Making one"
      },
      {
        "t": 39.4,
        "label": "Approved"
      },
      {
        "t": 51.3,
        "label": "Estimate: what a job costs"
      },
      {
        "t": 65.4,
        "label": "Making one"
      },
      {
        "t": 75.0,
        "label": "Freight"
      },
      {
        "t": 85.4,
        "label": "Send it"
      },
      {
        "t": 96.3,
        "label": "Turn it into an order"
      },
      {
        "t": 105.8,
        "label": "The rule"
      }
    ]
  },
  {
    "n": 13,
    "slug": "leadership-briefing",
    "title": "How AMBIT Runs: Leadership Briefing",
    "who": "Ownership and the executive team (admins only)",
    "roles": [
      "admin"
    ],
    "blurb": "How AMBIT runs in A.I.: how information flows, the standard every employee is held to, leading your people in the system, where it's going, and what Jeremiah needs from you.",
    "seconds": 664,
    "chapters": [
      {
        "t": 0.0,
        "label": "How AMBIT runs"
      },
      {
        "t": 44.0,
        "label": "The system on one page"
      },
      {
        "t": 146.6,
        "label": "How information flows"
      },
      {
        "t": 312.5,
        "label": "The standard"
      },
      {
        "t": 435.6,
        "label": "Leading in the system"
      },
      {
        "t": 524.9,
        "label": "Where we're taking it"
      },
      {
        "t": 616.2,
        "label": "What I need from you"
      }
    ],
    "adminOnly": true
  },
  {
    "n": 14,
    "slug": "change-prices",
    "title": "Prices: Change by %, by $, or for One Customer",
    "who": "Admins and price approvers",
    "roles": [
      "admin"
    ],
    "blurb": "Change many prices at once on the pricing dashboard (by percent, by dollars, or one new price, from a start date, with undo), or set one customer's own prices.",
    "seconds": 130,
    "chapters": [
      {
        "t": 3.6,
        "label": "Open the pricing dashboard"
      },
      {
        "t": 14.6,
        "label": "1. Who"
      },
      {
        "t": 31.4,
        "label": "2. Which items"
      },
      {
        "t": 39.6,
        "label": "3. Raise by %"
      },
      {
        "t": 48.1,
        "label": "Raise by $, or a new price"
      },
      {
        "t": 60.5,
        "label": "When it starts"
      },
      {
        "t": 73.0,
        "label": "Preview first"
      },
      {
        "t": 83.0,
        "label": "Apply"
      },
      {
        "t": 89.4,
        "label": "Undo"
      },
      {
        "t": 97.6,
        "label": "One customer"
      },
      {
        "t": 105.4,
        "label": "Type their price"
      },
      {
        "t": 119.0,
        "label": "Reps"
      }
    ]
  },
  {
    "n": 15,
    "slug": "inventory-hub",
    "title": "The Inventory Hub: Stock, Foam Lots and Counts",
    "who": "Warehouse managers",
    "roles": [
      "warehouse",
      "crm",
      "admin"
    ],
    "blurb": "Everything about stock in one place now the spreadsheets are retired: what needs you, stock, foam lots lot by lot, fixing a lot with a reason, spot checks and the full count.",
    "seconds": 135,
    "chapters": [
      {
        "t": 3.6,
        "label": "Open the Inventory Hub"
      },
      {
        "t": 12.4,
        "label": "What needs you"
      },
      {
        "t": 22.3,
        "label": "The tabs"
      },
      {
        "t": 32.0,
        "label": "Stock"
      },
      {
        "t": 46.9,
        "label": "Find an item"
      },
      {
        "t": 55.7,
        "label": "Foam lots"
      },
      {
        "t": 67.2,
        "label": "Fix a lot"
      },
      {
        "t": 84.9,
        "label": "Every change is kept"
      },
      {
        "t": 93.1,
        "label": "Spot checks"
      },
      {
        "t": 107.4,
        "label": "Count everything"
      },
      {
        "t": 123.3,
        "label": "The rule"
      }
    ]
  },
  {
    "n": 16,
    "slug": "credit-import",
    "title": "Credit: Import the QuickBooks Report",
    "who": "Accounting and admins",
    "roles": [
      "accounting",
      "admin"
    ],
    "blurb": "Import QuickBooks' A/R Aging Detail twice a day, so balances, past due, aging and every customer's available credit stay right.",
    "seconds": 88,
    "chapters": [
      {
        "t": 3.6,
        "label": "Why it matters"
      },
      {
        "t": 14.2,
        "label": "In QuickBooks"
      },
      {
        "t": 24.8,
        "label": "Import balances"
      },
      {
        "t": 35.2,
        "label": "Pick the file"
      },
      {
        "t": 42.2,
        "label": "Check it"
      },
      {
        "t": 53.8,
        "label": "Names it can't match"
      },
      {
        "t": 59.4,
        "label": "Import"
      },
      {
        "t": 67.3,
        "label": "What updates"
      },
      {
        "t": 79.2,
        "label": "Twice a day"
      }
    ]
  },
  {
    "n": 17,
    "slug": "credit-limit",
    "title": "Credit: Change a Customer's Credit Limit",
    "who": "Accounting and admins",
    "roles": [
      "accounting",
      "admin"
    ],
    "blurb": "Change a customer's credit status, line and terms, share a corporate line, set flags and leave a credit note the order desk sees.",
    "seconds": 94,
    "chapters": [
      {
        "t": 3.6,
        "label": "Open the customer"
      },
      {
        "t": 11.7,
        "label": "Their credit at a glance"
      },
      {
        "t": 24.3,
        "label": "Credit settings"
      },
      {
        "t": 30.1,
        "label": "Credit status"
      },
      {
        "t": 43.3,
        "label": "New line and terms"
      },
      {
        "t": 49.5,
        "label": "Corporate accounts"
      },
      {
        "t": 57.6,
        "label": "Flags"
      },
      {
        "t": 69.8,
        "label": "Credit note"
      },
      {
        "t": 75.3,
        "label": "Save"
      },
      {
        "t": 83.6,
        "label": "Check it"
      }
    ]
  },
  {
    "n": 18,
    "slug": "new-customer-setup",
    "title": "New Customers: Price Request to Account Setup",
    "who": "Sales reps and Accounting",
    "roles": [
      "sales_rep",
      "crm",
      "accounting",
      "admin"
    ],
    "blurb": "A new customer from start to first order: the price request, the credit application and account setup (together or by emailed link), and Accounting's approval with the line and terms.",
    "seconds": 173,
    "chapters": [
      {
        "t": 3.6,
        "label": "From price request to open account"
      },
      {
        "t": 13.8,
        "label": "Start with a price request"
      },
      {
        "t": 20.1,
        "label": "Customer details"
      },
      {
        "t": 32.9,
        "label": "Will they need a credit line?"
      },
      {
        "t": 42.9,
        "label": "Prices, then send"
      },
      {
        "t": 53.9,
        "label": "Next: open the account"
      },
      {
        "t": 64.4,
        "label": "Send them the link"
      },
      {
        "t": 73.9,
        "label": "The customer's email"
      },
      {
        "t": 80.2,
        "label": "They fill it in"
      },
      {
        "t": 89.3,
        "label": "Accounting: Waiting on me"
      },
      {
        "t": 96.4,
        "label": "Review the account setup"
      },
      {
        "t": 104.9,
        "label": "Approve: create the customer"
      },
      {
        "t": 115.4,
        "label": "Review the credit application"
      },
      {
        "t": 123.8,
        "label": "AMBIT verification"
      },
      {
        "t": 151.4,
        "label": "Set the line and terms"
      },
      {
        "t": 160.5,
        "label": "Ready to order"
      }
    ]
  },
  {
    "n": 19,
    "slug": "expense-reports",
    "title": "Expense Reports: Receipts, Approval and Payroll",
    "who": "Everyone with an AMBIT card, and approvers",
    "roles": [
      "sales_rep",
      "crm",
      "warehouse",
      "tech",
      "accounting",
      "admin"
    ],
    "blurb": "Snap every AMBIT card receipt, see your month, send it for approval; how approvers approve or send back, and how personal purchases go to payroll.",
    "seconds": 117,
    "chapters": [
      {
        "t": 3.6,
        "label": "How expenses work"
      },
      {
        "t": 14.8,
        "label": "Expenses"
      },
      {
        "t": 22.3,
        "label": "Snap the receipt"
      },
      {
        "t": 39.1,
        "label": "Check what it read"
      },
      {
        "t": 48.5,
        "label": "Which customer"
      },
      {
        "t": 60.1,
        "label": "Save"
      },
      {
        "t": 66.9,
        "label": "Your month"
      },
      {
        "t": 77.1,
        "label": "Send it"
      },
      {
        "t": 86.1,
        "label": "Approvers"
      },
      {
        "t": 96.4,
        "label": "Approve or send back"
      },
      {
        "t": 106.5,
        "label": "Payroll"
      }
    ]
  },
  {
    "n": 20,
    "slug": "text-alerts",
    "title": "Text Alerts for Staff and Customers",
    "who": "Everyone",
    "roles": [
      "sales_rep",
      "crm",
      "warehouse",
      "tech",
      "accounting",
      "admin"
    ],
    "blurb": "Turn on your text alerts, add a customer's mobile to an order (only with their OK), STOP, and the admin texting log.",
    "seconds": 81,
    "chapters": [
      {
        "t": 3.6,
        "label": "Text alerts"
      },
      {
        "t": 10.5,
        "label": "Turn on your text alerts"
      },
      {
        "t": 20.3,
        "label": "What you'll get"
      },
      {
        "t": 35.7,
        "label": "Customer texts on an order"
      },
      {
        "t": 42.5,
        "label": "Only with their OK"
      },
      {
        "t": 51.9,
        "label": "What customers get"
      },
      {
        "t": 57.2,
        "label": "STOP"
      },
      {
        "t": 66.6,
        "label": "Admin: the texting log"
      }
    ]
  },
  {
    "n": 21,
    "slug": "drop-ship-orders",
    "title": "Drop Ship Orders for Gun Parts",
    "who": "Sales reps and CRMs",
    "roles": [
      "sales_rep",
      "crm",
      "admin"
    ],
    "blurb": "Order gun parts CFS ships for any customer, in stock or not: the selling location, ship to the customer or an AMBIT location, and how it goes to CFS.",
    "seconds": 87,
    "chapters": [
      {
        "t": 3.6,
        "label": "Drop ship orders"
      },
      {
        "t": 13.2,
        "label": "Start a drop ship order"
      },
      {
        "t": 21.2,
        "label": "The selling location"
      },
      {
        "t": 27.4,
        "label": "The customer"
      },
      {
        "t": 31.7,
        "label": "Add the parts"
      },
      {
        "t": 40.8,
        "label": "Review it"
      },
      {
        "t": 47.2,
        "label": "Where CFS ships it"
      },
      {
        "t": 55.4,
        "label": "Send it"
      },
      {
        "t": 66.2,
        "label": "Same order desk steps"
      },
      {
        "t": 73.6,
        "label": "It goes to CFS"
      }
    ]
  },
  {
    "n": 22,
    "slug": "gun-parts-link",
    "title": "Gun Parts Link: Customers Pick Their Parts",
    "who": "Sales reps and CRMs",
    "roles": [
      "sales_rep",
      "crm",
      "admin"
    ],
    "blurb": "Save an order and send the customer a link: they tap their gun's parts on the diagram (English or Spanish, no prices) and you finish the order.",
    "seconds": 76,
    "chapters": [
      {
        "t": 3.6,
        "label": "The gun parts link"
      },
      {
        "t": 12.7,
        "label": "Save the order"
      },
      {
        "t": 24.0,
        "label": "Send the link"
      },
      {
        "t": 34.6,
        "label": "The customer picks their gun"
      },
      {
        "t": 46.0,
        "label": "They tap the parts"
      },
      {
        "t": 54.7,
        "label": "Add to my order"
      },
      {
        "t": 62.0,
        "label": "You finish the order"
      }
    ]
  }
];

export const howtoBySlug = (slug: string) => HOWTO.find((v) => v.slug === slug) ?? null;
/** The videos this person may see (leadership videos are for admins only). */
export const howtoFor = (admin: boolean) => HOWTO.filter((v) => admin || !v.adminOnly);
