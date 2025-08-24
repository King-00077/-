const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');
const path = require('path');

// 创建HTTP服务器
const server = http.createServer((req, res) => {
    // 设置CORS头
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    
    // 处理预检请求
    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }
    
    // 处理根路径请求
    if (req.url === '/' || req.url === '/index.html') {
        fs.readFile(path.join(__dirname, 'index.html'), (err, data) => {
            if (err) {
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                res.end('Error loading index.html');
                return;
            }
            res.writeHead(200, { 'Content-Type': 'text/html' });
            res.end(data);
        });
    } else if (req.url === '/favicon.ico') {
        // 处理favicon请求
        res.writeHead(204);
        res.end();
    } else {
        // 其他请求返回404
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
    }
});

// 嘴子名称映射
const MUZZLE_NAMES = {
    mozhang: '摸张',
    duying: '独赢',
    dongfeng: '东风',
    erwu: '二五'
};

// 初始化玩家数据
function initializePlayers() {
    const initialPlayerOrder = ['mozhang', 'duying', 'dongfeng', 'erwu'];
    return initialPlayerOrder.map((muzzle, index) => ({
        id: index + 1,
        name: MUZZLE_NAMES[muzzle],
        score: 0,
        muzzleType: muzzle,
        isBanker: index === 0,
        continuousBankerCount: 0
    }));
}

// 创建WebSocket服务器
const wss = new WebSocket.Server({ server });

// 存储所有客户端连接和游戏状态
let clients = [];
let gameState = {
    players: initializePlayers(),
    history: [],
    playerOrder: ['mozhang', 'duying', 'dongfeng', 'erwu'],
    manualAdjustments: []
};

// 存储玩家在线状态
let onlinePlayers = {};

// 处理WebSocket连接
wss.on('connection', function connection(ws) {
    console.log('新的客户端连接');
    clients.push(ws);
    
    // 发送当前游戏状态给新连接的客户端
    ws.send(JSON.stringify({
        type: 'full_state',
        state: gameState,
        onlinePlayers: onlinePlayers
    }));
    
    // 处理来自客户端的消息
    ws.on('message', function incoming(message) {
        try {
            const data = JSON.parse(message);
            
            if (data.type === 'player_joined') {
                // 处理玩家加入
                const muzzle = data.muzzle;
                onlinePlayers[muzzle] = true;
                
                // 记录连接的嘴子类型
                ws.muzzle = muzzle;
                
                // 广播玩家加入消息
                clients.forEach(client => {
                    if (client.readyState === WebSocket.OPEN) {
                        client.send(JSON.stringify({
                            type: 'player_joined',
                            muzzle: muzzle,
                            playerName: MUZZLE_NAMES[muzzle],
                            onlinePlayers: onlinePlayers
                        }));
                    }
                });
                
                console.log(`${MUZZLE_NAMES[muzzle]}进入房间`);
                return;
            }
            
            if (data.type === 'state_update') {
                // 更新服务器状态
                Object.assign(gameState, data.state);
                
                // 广播新状态给所有客户端（包括发送者）
                clients.forEach(client => {
                    if (client.readyState === WebSocket.OPEN) {
                        client.send(JSON.stringify({
                            type: 'state_update',
                            state: gameState,
                            onlinePlayers: onlinePlayers
                        }));
                    }
                });
                
                // 输出对局详情（简化格式）
                if (data.state.history && data.state.history.length > 0) {
                    const latestHistory = data.state.history[data.state.history.length - 1];
                    
                    // 只输出普通对局记录，不输出手动调整和结算记录
                    if (latestHistory.type !== 'manual' && latestHistory.type !== 'settlement' && 
                        latestHistory.playerPayments) {
                        
                        // 找出赢家和输家
                        let winner = null;
                        const losers = [];
                        
                        latestHistory.playerPayments.forEach(payment => {
                            if (payment.amount < 0) { // 负数是赢家（收入）
                                winner = payment;
                            } else if (payment.amount > 0) { // 正数是输家（支出）
                                losers.push(payment);
                            }
                        });
                        
                        if (winner && losers.length > 0) {
                            // 格式化输出：赢家嘴子+分数，输家嘴子-分数
                            let output = `"${winner.name}"+${Math.abs(winner.amount)}`;
                            losers.forEach(loser => {
                                output += `, "${loser.name}"-${loser.amount}`;
                            });
                            
                            console.log(output);
                        }
                    }
                }
            }
        } catch (error) {
            console.error('解析客户端消息失败:', error);
        }
    });
    
    // 处理连接关闭
    ws.on('close', function() {
        console.log('客户端断开连接');
        clients = clients.filter(client => client !== ws);
        
        // 更新在线玩家状态
        if (ws.muzzle) {
            onlinePlayers[ws.muzzle] = false;
            
            // 广播更新后的在线状态
            clients.forEach(client => {
                if (client.readyState === WebSocket.OPEN) {
                    client.send(JSON.stringify({
                        type: 'online_players_update',
                        onlinePlayers: onlinePlayers
                    }));
                }
            });
        }
    });
    
    // 处理错误
    ws.on('error', function(error) {
        console.error('WebSocket错误:', error);
    });
});

// 启动服务器
const PORT = 8080;
const HOST = '192.168.1.22';

server.listen(PORT, HOST, () => {
    console.log(`服务器运行在 http://${HOST}:${PORT}`);
});