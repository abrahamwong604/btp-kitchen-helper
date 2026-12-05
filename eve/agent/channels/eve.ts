import { eveChannel } from "eve/channels/eve";
import { localDev, none, vercelOidc } from "eve/channels/auth";

// Public hackathon demo: the web app and Keiki bridge call this channel.
export default eveChannel({ auth: [vercelOidc(), localDev(), none()] });
