--[[
	OBBY AVENTURA - Pantalla del jugador
	Pégalo como "LocalScript" dentro de StarterPlayer > StarterPlayerScripts.
	Muestra avisos (checkpoints, meta) y un botón para volver al inicio.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local jugador = Players.LocalPlayer
local remotos = ReplicatedStorage:WaitForChild("ObbyRemotos")
local notificar = remotos:WaitForChild("Notificar")
local reiniciar = remotos:WaitForChild("Reiniciar")

local gui = Instance.new("ScreenGui")
gui.Name = "ObbyUI"
gui.ResetOnSpawn = false
gui.Parent = jugador:WaitForChild("PlayerGui")

local function redondear(obj, radio)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, radio)
	c.Parent = obj
end

-- Aviso que baja desde arriba
local OCULTO = UDim2.new(0.5, 0, 0, -90)
local VISIBLE = UDim2.new(0.5, 0, 0, 20)

local aviso = Instance.new("TextLabel")
aviso.AnchorPoint = Vector2.new(0.5, 0)
aviso.Position = OCULTO
aviso.Size = UDim2.fromOffset(440, 64)
aviso.BackgroundColor3 = Color3.fromRGB(25, 25, 40)
aviso.BackgroundTransparency = 0.15
aviso.TextColor3 = Color3.new(1, 1, 1)
aviso.Font = Enum.Font.FredokaOne
aviso.TextScaled = true
aviso.Text = ""
aviso.Parent = gui
redondear(aviso, 14)
local relleno = Instance.new("UIPadding")
relleno.PaddingLeft = UDim.new(0, 12)
relleno.PaddingRight = UDim.new(0, 12)
relleno.PaddingTop = UDim.new(0, 8)
relleno.PaddingBottom = UDim.new(0, 8)
relleno.Parent = aviso

local turno = 0
notificar.OnClientEvent:Connect(function(texto, especial)
	turno += 1
	local mio = turno
	aviso.Text = texto
	aviso.BackgroundColor3 = especial and Color3.fromRGB(230, 160, 0) or Color3.fromRGB(25, 25, 40)
	TweenService:Create(aviso, TweenInfo.new(0.35, Enum.EasingStyle.Back), { Position = VISIBLE }):Play()
	task.wait(especial and 4 or 2.2)
	if mio == turno then
		TweenService:Create(aviso, TweenInfo.new(0.3), { Position = OCULTO }):Play()
	end
end)

-- Botón para volver al inicio (pide confirmación)
local boton = Instance.new("TextButton")
boton.AnchorPoint = Vector2.new(0, 1)
boton.Position = UDim2.new(0, 16, 1, -16)
boton.Size = UDim2.fromOffset(190, 46)
boton.BackgroundColor3 = Color3.fromRGB(200, 60, 60)
boton.TextColor3 = Color3.new(1, 1, 1)
boton.Font = Enum.Font.FredokaOne
boton.TextScaled = true
boton.Text = "↺ Volver al inicio"
boton.Parent = gui
redondear(boton, 12)

local confirmando = false
boton.Activated:Connect(function()
	if not confirmando then
		confirmando = true
		boton.Text = "¿Seguro? Toca otra vez"
		task.delay(3, function()
			confirmando = false
			boton.Text = "↺ Volver al inicio"
		end)
		return
	end
	confirmando = false
	boton.Text = "↺ Volver al inicio"
	reiniciar:FireServer()
end)
