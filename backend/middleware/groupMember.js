const mongoose = require("mongoose");
const Group = require("../models/Group");

// Loads the group and makes sure the logged-in user is a member of it.
const requireGroupMember = async (req, res, next) => {
  const { groupId } = req.params;
  if (!mongoose.isValidObjectId(groupId)) {
    return res.status(400).json({ message: "Invalid group id" });
  }
  const group = await Group.findById(groupId);
  if (!group) return res.status(404).json({ message: "Group not found" });

  const isMember = group.members.some((m) => m.equals(req.user._id));
  if (!isMember) return res.status(403).json({ message: "You are not a member of this group" });

  req.group = group;
  next();
};

module.exports = { requireGroupMember };
