#!/usr/bin/env python

from .rabbitmq import RabbitMQConnection

pikaConn = RabbitMQConnection(username="user", password="changeme")
pikaConn.connect()