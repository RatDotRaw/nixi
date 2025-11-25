```
Topic Exchange: nixi_topic
│
├── twitch.chat
├── twitch.events
│
├── ai.settings
├── ai.chatcompletion
├── ai.steamchatcompletion
│
├── host.chat
└── host.image
```

## Message payload

For sending a message, you should look at what each topic expects to receive

For **ai.chatcompletion** **ai.steamchatcompletion**:

Sending a request:
```
interface RPCRequest {
  method: string;
  params: unknown;
}
```

Receiving a request:
```
interface RPCResponse {
  success: boolean,
  result?: any,        // only present if success: true
  error?: {
    message: string,   // required
    code?: string,     // optional error category
    stack?: string     // only in development!
  }
}
```