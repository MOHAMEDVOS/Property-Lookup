// A new site also needs its reading in extract.js and a host_permissions line in manifest.json.
const SITES = {
  zillow: {
    name: 'Zillow',
    brand: '#006aff',
    estimate: 'Zestimate',
    start: (a) => `https://www.zillow.com/homes/${a.trim().replace(/[,#]/g, '').replace(/\s+/g, '-')}_rb/`,
  },
  redfin: {
    name: 'Redfin',
    brand: '#d92228',
    estimate: 'Redfin Estimate',
    start: () => 'https://www.redfin.com/robots.txt', // any small redfin.com page: extract.js searches from it
  },
};

const hasData = (result) => !!result && !result.blocked && !result.error && !result.noMatch;

// extract.js sets listPrice on listed homes only.
const priceOf = (result) => result?.estimate || result?.soldPrice || result?.listPrice || 0;
