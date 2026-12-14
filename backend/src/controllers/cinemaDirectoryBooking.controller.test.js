const { calculateAmount } = require("./cinemaDirectoryBooking.controller");

describe("application booking price calculation", () => {
  test("calculates ticket subtotal, convenience fee, tax, and total from selected categories", () => {
    const amounts = calculateAmount(
      [{ category: "regular" }, { category: "premium" }],
      {
        categories: {
          regular: { unitPrice: 180 },
          premium: { unitPrice: 280 },
        },
        convenienceFeeFlat: 18,
        convenienceFeeRate: 0.05,
        taxRate: 0.1,
      },
    );

    expect(amounts).toEqual({
      subtotal: 460,
      convenienceFee: 41,
      tax: 50.1,
      totalAmount: 551.1,
    });
  });
});
