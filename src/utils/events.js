const EventEmitter = require("events");

const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(0);

module.exports = { orderEvents };
