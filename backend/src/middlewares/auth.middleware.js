
const jwt = require("jsonwebtoken");
const User = require("../models/User");

module.exports = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    const bearerToken = typeof authHeader === "string"
      ? /^Bearer ([^\s]+)$/i.exec(authHeader)
      : null;
    if (!bearerToken) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const decoded = jwt.verify(bearerToken[1], process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
    if (typeof decoded.id !== "string" || !decoded.id) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token",
      });
    }

    const user = await User.findById(decoded.id);

    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: "Invalid or inactive account",
      });
    }

    req.user = {
      id: user._id,
      email: user.email,
      name: user.name,
      role: user.role,
      ownerAdminLogin: decoded.ownerAdminLogin === true,
      adminCredentialId: typeof decoded.adminCredentialId === "string"
        ? decoded.adminCredentialId
        : null,
    };

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token",
    });
  }
};
