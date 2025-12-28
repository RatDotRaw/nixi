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

For sending a message, you should look at what each routing key expects to receive.
The following are the most basic message body which other routing key's are build off of.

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
For **ai.chatcompletion** **ai.steamchatcompletion**:

Sending a request:
```
interface RPCRequest {
  method: string;
  params: {
    sender: string, // Must match an existing participant name.
    content: string,
    img: string[]   // list of Base64 strings
  };
}
```

Receiving a request:
```
interface RPCResponse {
  success: boolean,
  result?: {         // only present if success: true
    sender: string,
    content: string
  },
  error?: {
    message: string, // required
    code?: string,   // optional error category
    stack?: string   // only in development!
  }
}
```