#!/usr/bin/env python

import pika
from threading import Lock

class RabbitMQConnection():
    """A singleton class to hold the pika connection"""

    _instance = None
    _lock = Lock()
    
    def __new__(cls, *args, **kwargs):
        with cls._lock:
            if cls._instance is None:
                cls._instance = super().__new__(cls)
        return cls._instance
            
    def __init__(self, host="localhost", port=5672, username=None, password=None):
        self.host = host
        self.port = port
        self.username = username
        self.password = password
        
        self.connection = None
        self.channel = None
    
    def connect(self):
        """Establish a connection to RabbitMQ."""
        try:
            if self.connection and not self.connection.is_closed:
                return

            credentials = None
            if self.username and self.password:
                credentials = pika.PlainCredentials(self.username, self.password)

            parameters = pika.ConnectionParameters(
                host=self.host,
                port=self.port,
                credentials=credentials,
                heartbeat=600,
                # connection_timeout=15
            )

            self.connection = pika.BlockingConnection(parameters)
            self.channel = self.connection.channel()
        except pika.exceptions.AMQPError as e:
            raise RuntimeError(f"Failed to connect to RabbitMQ: {str(e)}")
    
    def get_channel(self):
        """Get the RabbitMQ channel."""
        if not self.channel:
            raise RuntimeError("Connection not established. Connect first.")
        return self.channel
    
    def close(self):
        """Close the connection to RabbitMQ."""
        if self.channel:
            self.channel.close()
        if self.connection:
            self.connection.close()
        self.connection = None
        self.channel = None
            