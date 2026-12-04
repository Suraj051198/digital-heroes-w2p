const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });

/** 12345 paise -> "₹123.45" */
export const formatPaise = (paise: number) => inr.format(paise / 100);
