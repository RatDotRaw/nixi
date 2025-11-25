from dialogic.agent.base_agent import BaseAgent
import dialogic.core.prompt_loader as prompt_loader
from dialogic.api.api_factory import APIFactory

import json

from .rabbitmq_conn import pikaConn

class Nixi(BaseAgent):
    exchange = "actors"
    routing_key = "nixi"

    def initialize(self):
        mem = self.chatMemory
        
        # create a memory buffer for system prompts
        buffer = mem.create("system")
        msgs = mem.create("messages")
        
        msgs.max_entries = 75;
        
        # load persona, expression, bbcode prompt
        persona = prompt_loader.load_prompt("persona.md", base_path="./data/prompts")  
        expessions = prompt_loader.load_prompt("emotions.md", base_path="./data/prompts")
        bbcode = prompt_loader.load_prompt("bbcode.md", base_path="./data/prompts")  
        buffer.insert("system", persona)
        buffer.insert("system", expessions)
        buffer.insert("system", bbcode)
    
        # load api 
        api = APIFactory.create_api("ollama", "qwen3:8b")
        self.api = api
        api.base_url = "http://localhost:11434"
        
        # pika
        channel = pikaConn.channel
        self.channel = channel
        
        # declare exchange
        channel.exchange_declare(
            exchange=self.exchange,
            exchange_type='topic',
            arguments={
                'x-message-ttl': 600000 # 60 minutes in milliseconds 
            }
        )
        
        channel.queue_declare(queue=self.routing_key)
        channel.queue_bind(
            exchange=self.exchange,
            queue=self.routing_key,
            arguments={
                'x-message-ttl': 10000 # in milliseconds
            }
        )
        
    def process(self, input_data):
        mem = self.chatMemory
        api = self.api
        
        mem.tick_ttl()
        mem.expire()
        
        # add message to buffer
        msgs = mem.get_message_buffer("messages")
        msgs.insert("user", input_data)
        
        all_msgs = mem.get_all_messages()
        response = api.chat_completion(all_msgs)
        msgs.insert("assistant", response["message"]["content"])
        
        print("#"*50)
        print(response["message"]["content"])
        print("#"*50)
        
        rmq_json = {
            "message": response["message"]["content"]
        }
        
        self.channel.basic_publish(
            exchange=self.exchange,
            routing_key=self.routing_key,
            body=json.dumps(rmq_json)
        )
        
    def exit():
        pass