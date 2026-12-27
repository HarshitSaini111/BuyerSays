# BuyerSays

Reads the reviews of a product for you and sums them up: what buyers liked, what went wrong, in their own words.

Open a product on a shopping site and press **Sum up the reviews** in the bottom right corner.

## Install

1. Press **Code**, then **Download ZIP**, and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Press **Load unpacked** and choose the unzipped folder.
4. Refresh the shopping pages that were already open.

## Where it works

| Shop | Reviews it reads |
|---|---|
| Flipkart, Myntra, Nykaa, Snapdeal, Ajio, and shops that use Judge.me | Goes through the review pages for you, so you don't have to open them |
| Meesho | All that Meesho gives out |
| Amazon | The ones on the product page, plus the ratings of all buyers. Amazon keeps the rest behind sign-in |
| Other shops | The ones on the page, where it can find them |

The percentage next to the button is the share of the reviews to read. More reviews take longer. For very popular products it reads a large sample, because shops do not give out every review.

## Privacy

Everything happens in your browser. BuyerSays has no server, no account and no tracking. Chrome says it can read data on all websites, because any website can be a shop. The button shows only on product pages.

## Good to know

It matches words and does not use AI, so it can misread sarcasm or Hindi script. **Copy for an AI** copies the reviews for ChatGPT, Claude or Gemini.

## Test

`node test.mjs` needs Node and Google Chrome.
