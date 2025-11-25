```
Topic Exchange: nixi_topic
│
├── twich.chat
├── twich.events
│
├── ai.settings
├── ai.chatcompletion
├── ai.steamchatcompletion
│
├── host.chat
└── host.image
```

## Message payload
 ```
 {
    "uuid": "uuid",
    "method": "methodName",
    "error": {
        "code": 123,
        "message": ""
    },
    "params": {},
    "result": {},
    "replyTo": [
        "queue1",
        "queue2"
    ]
}
 ```
