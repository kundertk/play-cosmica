# ---------------------------------------------------------------------------
# Cosmica - All rights reserved by NeuroJump Trademark 2018
# ai.py
# Written by Chris Lewis
# ---------------------------------------------------------------------------
# An AI is a player controlled by the computer
# ---------------------------------------------------------------------------
import ast
import random
import string
from datetime import datetime, timezone
from anw.func import root, funcs, globals, storedata
from pathfinding.core.diagonal_movement import DiagonalMovement
from pathfinding.core.grid import Grid
from pathfinding.finder.a_star import AStarFinder

ai_types = [{'type':'1', 'name':'patton', 'tech':20, 'minthreat':1.2, 'aggressiveness':0.95},
            {'type':'2', 'name':'montgomery', 'tech':20, 'minthreat':0.6, 'aggressiveness':0.6},
            {'type':'3', 'name':'yamato', 'tech':20, 'minthreat':0.8, 'aggressiveness':0.8}
            ]

ai_builds_techreq = {'misc': [ ['1'], ['107','111'] ],
                     'depot': [ ['1'], ['107', '111'] ],
                     'defence': [ ['1'], ['101'] ],
                     'energy': [ ['1'], ['118'] ],
                     'array': [ ['1'], ['129'] ],
                     'alloy': [ ['1'], ['111'] ],
                     }
                      

ai_builds = {'misc0':{10:['2-RC'],
                         15:['2-RC','5-AF'],
                         20:['5-RC'],
                         30:['5-RC','25-AF'],
                         40:['35-AF','5-WG'],
                         50:['45-AF','5-WG']},
             'misc1':{10:['10-RC'],
                         15:['9-RC','5-AF','1-DC'],
                         20:['20-RC'],
                         30:['5-RC','25-AF'],
                         40:['35-AF','5-WG'],
                         50:['45-AF','5-WG']},
             'depot0':{10:['1-FA','1-MA','1-SY','1-MI','2-WG','2-AF'],
                         15:['1-FA','1-MA','2-SY','2-MI','2-WG','3-AF'],
                         20:['1-FA','1-MA','3-SY','2-MI','3-WG','5-AF'],
                         30:['2-FA','5-RC','2-MA','3-SY','3-MI','10-AF'],
                         40:['2-SY','2-MI','10-RC','1-FA','1-MA','18-AF','1-SC','1-DC'],
                         50:['28-AF','6-RC','2-FA','2-MA','3-SY','3-MI']},
             'depot1':{10:['1-FA','1-MA','1-SY','1-MI','2-WG','2-AF'],
                         15:['1-FA','1-MA','2-SY','2-MI','2-WG','3-AF'],
                         20:['1-FA','1-MA','3-SY','2-MI','3-WG','5-AF'],
                         30:['2-FA','5-RC','2-MA','3-SY','3-MI','9-AF'],
                         40:['2-SY','2-MI','10-RC','1-FA','1-MA','18-AF','1-SC','1-DC'],
                         50:['25-AF','6-RC','2-FA','2-MA','3-SY','3-MI']},
             'defence0':{10:['1-RS'],
                         15:['1-RS'],
                         20:['1-RS'],
                         30:['1-RS'],
                         40:['20-MF'],
                         50:['25-MF']},
             'defence1':{10:['4-MF','1-RS','1-JS'],
                         15:['6-MF','2-RS','1-JS'],
                         20:['8-MF','2-RS','2-JS'],
                         30:['12-MF','3-RS','3-JS'],
                         40:['20-MF'],
                         50:['25-MF']},
             'alloy0':{10:['10-AF'],
                         15:['15-AF'],
                         20:['20-AF'],
                         30:['30-AF'],
                         40:['40-AF'],
                         50:['50-AF']},
             'alloy1':{10:['10-AF'],
                         15:['15-AF'],
                         20:['20-AF'],
                         30:['30-AF'],
                         40:['40-AF'],
                         50:['50-AF']},
             'energy0':{10:['10-CM'],
                         15:['15-CM'],
                         20:['20-CM'],
                         30:['30-CM'],
                         40:['40-CM'],
                         50:['50-CM']},
             'energy1':{10:['10-CM'],
                         15:['15-CM'],
                         20:['20-CM'],
                         30:['30-CM'],
                         40:['40-CM'],
                         50:['50-CM']},
             'array0':{10:['10-SS'],
                         15:['15-SS'],
                         20:['20-SS'],
                         30:['30-SS'],
                         40:['40-SS'],
                         50:['50-SS']},
             'array1':{10:['10-RS'],
                         15:['15-SS'],
                         20:['20-SS'],
                         30:['30-SS'],
                         40:['40-SS'],
                         50:['50-SS']}
             }

# Small captured worlds need valid plans too.
for _plan in ('energy0', 'energy1'):
    ai_builds[_plan][5] = ['5-CM']
for _plan in ('array0', 'array1'):
    ai_builds[_plan][5] = ['5-SS']
for _plan in ('alloy0', 'alloy1', 'misc0', 'misc1'):
    ai_builds[_plan][5] = ['5-AF']
for _plan in ('defence0', 'defence1'):
    ai_builds[_plan][5] = ['1-RS']
for _plan in ('depot0', 'depot1'):
    ai_builds[_plan][5] = ['1-SY', '1-MI', '1-AF']

class AIPlayer(root.Root):
    """An AI Player runs an empire on its own"""
    def __init__(self, args):
        # Attributes
        self.id = str() # Unique Game Object ID
        self.type = str() # ai type
        self.name = str() # Name of AI
        self.tech = int() # Initial tech that AI player will add to each tech item
        self.minthreat = float() # minimum threat AI player will tolerate on border planets before they go defensive
        self.aggressiveness = float() # how aggressive the ai is for attacking
        self.defaultAttributes = ('id', 'type', 'name', 'tech')
        self.setAttributes(args)
        self.mySystemOrders = {} # key = systemID, value = system assessment and orders for round
        self.setRandomAI()
        self.topIndustry = {} # key = industry string desc, value = best industry data obj avail
        self.tempSystems = [] # used to aid in connecting systems to homeworld
        self.round = 0
        self.myEmpireID = ''
        self.myHomeworldID = ''
        self.myGalaxy = None
        self.myEmpire = None
        self.myShipDesigns = None
        self.myDroneDesigns = None
        self.clusterCount = 1
        self.lastKnownIntel = {}  # system ID -> independently timestamped observations

    def setMyShipDesignsFromFile(self, path):
        """Ship Designs come from a file which has them pickled and ready for use"""
        self.myShipDesigns = storedata.loadFromFile('%s/shipdesigns.ai' % path)
        self.myShipDesigns.reverse()
        
    def setMyDroneDesignsFromFile(self, path):
        """Drone Designs come from a file which has them pickled and ready for use"""
        self.myDroneDesigns = storedata.loadFromFile('%s/dronedesigns.ai' % path)
        self.myDroneDesigns.reverse()
        
    def setRandomAI(self):
        """Retrieve and set a random AI Player from choices avaialble"""
        myAI = random.choice(ai_types)
        self.type = myAI['type']
        self.name = myAI['name']
        self.tech = myAI['tech']
        self.minthreat = myAI['minthreat']
        self.aggressiveness = myAI['aggressiveness']
    
    def setMyGalaxy(self, galaxyObject):
        """Set the Galaxy Object Owner of this AI Player"""
        self.myGalaxy = galaxyObject
        galaxyObject.AIPlayers[self.id] = self
    
    def setMyEmpire(self, empireObject):
        """Set the Empire of this AI Player"""
        self.myEmpire = empireObject
        self.myEmpireID = empireObject.id
        empireObject.myAIPlayer = self
    
    def setLog(self, message):
        """Set a log message for this AI player"""
        activity = self.__dict__.setdefault('observerActivity', [])
        activity.append({'round': self.myGalaxy.currentRound, 'time': datetime.now(timezone.utc).isoformat(),
                         'kind': 'error' if 'ERROR' in message.upper() else 'stage' if message.startswith('========') else 'decision',
                         'message': str(message)[:1000]})
        del activity[:-500]
        myInfo = 'ROUND(%d):%s:' % (self.myGalaxy.currentRound, self.name)
        file_object = open('ai_%s.log' % self.myEmpire.name[:3], 'a')
        file_object.write(myInfo+message+'\n')
        file_object.close()
        
    def doMyTurn(self):
        """Do the AI round of decisions"""
        try:
            self.setLog('========reset')
            self.reset()
            self.setLog('========assessSituation')
            self.assessSituation()
            self.setLog('========updateRound')
            self.updateRound()
            self.setLog('========doMyTech')
            self.doMyTech()
            self.setLog('========getClusterBuildOrders')
            self.getClusterBuildOrders()
            self.setLog('========doMySystemBuilds')
            self.doMySystemBuilds()
            self.ensureMarineInstallation()
            self.ensureWarpGates()
            self.setLog('========updateCityFocus')
            self.updateCityFocus()
            self.setLog('========moveFleets')
            self.moveFleets() # reserve gate capacity for ship movements first
            self.setLog('========depotOrders')
            self.depotOrders()
            self.setLog('========buildShips')
            self.buildShips()
            self.setLog('========buildMarines')
            self.buildMarines()
            self.setLog('========completed')
        except Exception as error:
            self.setLog('========ERROR with doMyTurn==========!!! %s: %s' % (type(error).__name__, error))
        
    def moveFleets(self):
        #create a list of systems where I have ships to give them orders
        try:
            myFleetLocations = []
            for shipID, myShip in self.myGalaxy.ships.items():
                if myShip.empireID == self.myEmpireID and myShip.toSystem not in myFleetLocations and myShip.fromSystem == myShip.toSystem:
                    myFleetLocations.append(myShip.toSystem)
            
            for mySystemID in myFleetLocations:
                mySystem = self.myGalaxy.systems[mySystemID]
                if mySystem.myEmpireID != self.myEmpireID:
                    # Hold a cleared orbit while the invasion force follows.
                    self.invasionAnalysis(mySystem)
                    continue
                targetSystems = self.findTargetSystems(mySystem)
                if targetSystems != []:
                    targetSystem = random.choice(targetSystems)
                    if (targetSystem.id in mySystem.connectedSystems and
                            self.knownIntel(targetSystem, 'shipReport') is None):
                        self.invasionAnalysis(targetSystem)
                        continue
                    if sum(ship.empireID == self.myEmpireID for ship in self.myGalaxy.ships.values()) < 4:
                        continue
                    if targetSystem.id not in mySystem.connectedSystems:
                        # not on the border so just pick a system to get closer
                        closestSystem = self.moveCloserToTargetSystem(mySystem, targetSystem)
                        if closestSystem != mySystem:
                            if closestSystem.id in mySystem.connectedSystems:
                                self.warpEverythingToSystem(closestSystem, sendRegiments=False)
                            else:
                                capacity = min(mySystem.availWGC - mySystem.usedWGC,
                                               closestSystem.availWGC - closestSystem.usedWGC)
                                ships = [ship.id for ship in self.myGalaxy.ships.values()
                                         if ship.empireID == self.myEmpireID and ship.fromSystem == ship.toSystem == mySystem.id]
                                if capacity > 0 and ships:
                                    result = self.myGalaxy.moveShips(ships[:capacity], self.myEmpireID, closestSystem.id)
                                    if result != 1:
                                        self.setLog('ERROR moving ships through warp gate: %s' % result)
                    else:
                        # on the border so be careful what we warp to the system
                        self.invasionAnalysis(targetSystem)
            self.moveRegimentsToFleet()
        except Exception as error:
            self.setLog('general error moving ships and regiments, round:%d: %s' % (self.round, error))

    def moveRegimentsToFleet(self):
        """Bring stationary troops through owned systems to a fleet or its staging point."""
        from collections import deque

        fleet_locations = {ship.fromSystem for ship in self.myGalaxy.ships.values()
                           if ship.empireID == self.myEmpireID and ship.fromSystem == ship.toSystem}
        staging = set()
        for system_id in fleet_locations:
            system = self.myGalaxy.systems[system_id]
            if system.myEmpireID == self.myEmpireID:
                staging.add(system_id)
            else:
                staging.update(neighbor for neighbor in system.connectedSystems
                               if self.myGalaxy.systems[neighbor].myEmpireID == self.myEmpireID)
        if not staging:
            return
        groups = {}
        for regiment in self.myGalaxy.regiments.values():
            if regiment.empireID == self.myEmpireID and regiment.fromSystem == regiment.toSystem:
                groups.setdefault(regiment.fromSystem, []).append(regiment.id)
        for source_id, regiment_ids in groups.items():
            if source_id in staging:
                continue
            queue = deque([(source_id, None)])
            visited = {source_id}
            while queue:
                current, first_step = queue.popleft()
                if current in staging:
                    result = self.myGalaxy.moveReg(regiment_ids, self.myEmpireID, first_step)
                    if result != 1:
                        self.setLog('ERROR moving troops toward fleet from %s: %s' % (source_id, result))
                    break
                for neighbor in self.myGalaxy.systems[current].connectedSystems:
                    if neighbor not in visited and self.myGalaxy.systems[neighbor].myEmpireID == self.myEmpireID:
                        visited.add(neighbor)
                        queue.append((neighbor, first_step or neighbor))
    
    def invasionAnalysis(self, targetSystem):
        """Clear defending ships before sending exposed troop transports."""
        targetSystemFleetStrength = 0
        targetSystemArmyStrength = 0
        myConnectedFleetStrength = 0
        myConnectedArmyStrength = 0
        
        targetSystemFleetStrength = self.calcFleetStrength(targetSystem, calcMyStrength=False)
        targetSystemArmyStrength = self.calcMarineStrength(targetSystem, calcMyStrength=False)
        
        for systemID in targetSystem.connectedSystems:
            connectedSystem = self.myGalaxy.systems[systemID]
            if (connectedSystem.myEmpireID == self.myEmpireID):
                myConnectedFleetStrength += self.calcFleetStrength(connectedSystem, calcMyStrength=True)
                myConnectedArmyStrength += self.calcMarineStrength(connectedSystem, calcMyStrength=True)
        
        presentFleetStrength = self.calcFleetStrength(targetSystem, calcMyStrength=True)
        report = self.knownIntel(targetSystem, 'shipReport')
        if report is None and not any(
                ship.empireID == self.myEmpireID and ship.fromSystem == targetSystem.id
                for ship in self.myGalaxy.ships.values()):
            self.sendScout(targetSystem)
            return
        # Ships in transit have not yet cleared orbit. Do not expose troop
        # transports until an owned ship is actually present after combat.
        orbit_secured = any(ship.empireID == self.myEmpireID
                            and ship.fromSystem == ship.toSystem == targetSystem.id
                            for ship in self.myGalaxy.ships.values())
        if targetSystemFleetStrength > 0 or not orbit_secured:
            if myConnectedFleetStrength > targetSystemFleetStrength and self.aggressiveness >= random.random():
                self.warpEverythingToSystem(targetSystem, sendRegiments=False)
            return
        if myConnectedArmyStrength > targetSystemArmyStrength and self.aggressiveness >= random.random():
            self.warpEverythingToSystem(targetSystem)

    def sendScout(self, targetSystem):
        """Send one lowest-value mobile ship to investigate an unknown orbit."""
        # A ship already en route or present is scouting this system.
        if any(ship.empireID == self.myEmpireID and ship.toSystem == targetSystem.id
               for ship in self.myGalaxy.ships.values()):
            return
        candidates = [ship for ship in self.myGalaxy.ships.values()
                      if ship.empireID == self.myEmpireID
                      and ship.fromSystem == ship.toSystem
                      and ship.fromSystem in targetSystem.connectedSystems
                      and self.myGalaxy.systems[ship.fromSystem].myEmpireID == self.myEmpireID
                      and ship.myShipHull.function != 'platform'
                      and not ship.isTransport]
        if not candidates:
            return
        scout = min(candidates, key=lambda ship: (ship.myDesign.getMyBattleValue(), int(ship.id)))
        result = self.myGalaxy.moveShips([scout.id], self.myEmpireID, targetSystem.id)
        if result == 1:
            self.setLog('SCOUT %s to %s, round:%d' % (scout.name, targetSystem.name, self.round))
        else:
            self.setLog('ERROR moving scout to %s: %s' % (targetSystem.name, result))

    def warpEverythingToSystem(self, targetSystem, sendRegiments=True):
        """Warp everything to the target system"""
        shipDict = {}
        regDict = {}
        for shipID, myShip in self.myGalaxy.ships.items():
            if myShip.empireID == self.myEmpireID and myShip.toSystem == myShip.fromSystem and myShip.fromSystem in targetSystem.connectedSystems:
                if myShip.fromSystem not in list(shipDict.keys()):
                    shipDict[myShip.fromSystem] = [shipID]
                else:
                    shipDict[myShip.fromSystem].append(shipID)
        
        for regID, myReg in self.myGalaxy.regiments.items():
            if myReg.empireID == self.myEmpireID and myReg.toSystem == myReg.fromSystem and myReg.fromSystem in targetSystem.connectedSystems:
                if myReg.fromSystem not in list(regDict.keys()):
                    regDict[myReg.fromSystem] = [regID]
                else:
                    regDict[myReg.fromSystem].append(regID)
        
        if shipDict != {}:
            for fromSystemID, shipList in shipDict.items():
                result = self.myGalaxy.moveShips(shipList, self.myEmpireID, targetSystem.id)
                if result == 1:
                    self.setLog('MOVED %d SHIPS to %s, round:%d' % (len(shipList), targetSystem.name, self.round))
                else:
                    self.setLog('ERROR moving ships to %s, round:%d, Error: %s' % (targetSystem.name, self.round, result))
                
        if sendRegiments and regDict != {}:
            for fromSystemID, regList in regDict.items():
                result = self.myGalaxy.moveReg(regList, self.myEmpireID, targetSystem.id)
                if result == 1:
                    self.setLog('MOVED %d MARINES to %s, round:%d' % (len(regList), targetSystem.name, self.round))
                else:
                    self.setLog('ERROR moving marines to %s, round:%d, Error: %s' % (targetSystem.name, self.round, result))

    def findTargetSystems(self, mySystem):
        """Find a target system to move to"""
        from collections import deque
        queue = deque([(mySystem.id, 0)])
        visited = {mySystem.id}
        closest = []
        closest_distance = None
        while queue:
            system_id, distance = queue.popleft()
            if closest_distance is not None and distance >= closest_distance:
                continue
            system = self.myGalaxy.systems[system_id]
            for neighbor in system.getAllConnections():
                if neighbor in visited:
                    continue
                visited.add(neighbor)
                target = self.myGalaxy.systems[neighbor]
                if target.myEmpireID == self.myEmpireID:
                    queue.append((neighbor, distance + 1))
                elif globals.diplomacy[self.myEmpire.diplomacy[target.myEmpireID].diplomacyID]['move'] == 1:
                    closest_distance = distance + 1
                    closest.append(target)
        return closest

    def getSystemGridX(self, mySystem):
        return int(mySystem.x / self.myGalaxy.systemSize) - 1
    
    def getSystemGridY(self, mySystem):
        return int(mySystem.y / self.myGalaxy.systemSize) - 1

    def moveCloserToTargetSystem(self, mySystem, targetSystem):
        """decide on a system to travel to that is on the way to the target system"""
        from collections import deque
        queue = deque([(mySystem.id, None)])
        visited = {mySystem.id}
        while queue:
            system_id, first = queue.popleft()
            system = self.myGalaxy.systems[system_id]
            for neighbor in system.getAllConnections():
                if neighbor in visited:
                    continue
                next_system = self.myGalaxy.systems[neighbor]
                step = first or neighbor
                if neighbor == targetSystem.id:
                    return self.myGalaxy.systems[step]
                # Do not plan a shortcut through a system we do not control.
                if next_system.myEmpireID == self.myEmpireID:
                    visited.add(neighbor)
                    queue.append((neighbor, step))
        return mySystem

    def rememberRadarReport(self, system):
        """Remember only radar data actually available to this empire."""
        report = system.intelReport.get(self.myEmpireID, {})
        observed_round = report.get('round', 0)
        if not observed_round:
            return
        memory = self.__dict__.setdefault('lastKnownIntel', {}).setdefault(system.id, {})
        for field in ('shipReport', 'marineReport', 'industryReport'):
            previous = memory.get(field)
            if (previous is None or observed_round > previous['round'] or
                    (observed_round == previous['round'] and previous['source'] == 'radar')):
                memory[field] = {'round': observed_round, 'source': 'radar',
                                 'data': dict(report.get(field, {}))}

    def knownIntel(self, system, field):
        """Return current radar, or the last observation, with its original age."""
        self.rememberRadarReport(system)
        report = system.intelReport.get(self.myEmpireID, {})
        # Round zero is normally the blank report, but retain support for
        # directly supplied reports in existing game fixtures.
        if not report.get('round') and report.get(field):
            return {'round': 0, 'source': 'radar', 'data': report[field]}
        return self.__dict__.setdefault('lastKnownIntel', {}).get(system.id, {}).get(field)

    def rememberOccupiedOrbit(self, system):
        """Remember hulls visible to our ship in orbit, excluding incoming orders."""
        if system.myEmpireID == self.myEmpireID or not any(
                ship.empireID == self.myEmpireID and ship.fromSystem == system.id
                for ship in self.myGalaxy.ships.values()):
            return
        memory = self.__dict__.setdefault('lastKnownIntel', {}).setdefault(system.id, {})
        previous = memory.get('shipReport')
        if previous is not None and previous['round'] >= self.myGalaxy.currentRound:
            return
        hull_counts = {}
        for ship in self.myGalaxy.ships.values():
            if ship.fromSystem == system.id and ship.empireID != self.myEmpireID:
                name = ship.myShipHull.name
                hull_counts[name] = hull_counts.get(name, 0) + 1
        memory['shipReport'] = {'round': self.myGalaxy.currentRound, 'source': 'orbit',
                                'data': {str(index): '%d - %s' % (count, name)
                                         for index, (name, count) in enumerate(sorted(hull_counts.items()))}}

    def rememberBattleResult(self, battle, result):
        """Remember ships observed surviving a battle this empire fought in.

        This records only the ships in the actual battle snapshot, not other
        ships or private orders at the system. Ground intelligence is separate.
        """
        if self.myEmpireID not in battle.empiresDict or not any(
                ship['empireID'] == self.myEmpireID for ship in battle.shipsDict.values()):
            return
        memory = self.__dict__.setdefault('lastKnownIntel', {}).setdefault(battle.systemID, {})
        previous = memory.get('shipReport')
        if previous is not None and previous['round'] > battle.round:
            return
        hull_counts = {}
        for ship_id, ship in battle.shipsDict.items():
            outcome = result['ships'].get(ship_id)
            if not outcome or not outcome['alive']:
                continue
            owner = outcome.get('takenOverBy') or ship['empireID']
            if owner == self.myEmpireID:
                continue
            design = battle.empiresDict[ship['empireID']]['shipDesigns'][ship['designID']]
            hull = self.myGalaxy.shiphulldata[design['shipHullID']]
            hull_counts[hull.name] = hull_counts.get(hull.name, 0) + 1
        memory['shipReport'] = {'round': battle.round, 'source': 'battle', 'scope': 'battle participants',
                                'data': {str(index): '%d - %s' % (count, name)
                                         for index, (name, count) in enumerate(sorted(hull_counts.items()))}}

    def rememberGroundBattle(self, system, observed_round, defending_marines, militia, defender_losses):
        """Remember the reported defender count and losses, not hidden orders."""
        memory = self.__dict__.setdefault('lastKnownIntel', {}).setdefault(system.id, {})
        previous = memory.get('groundBattleReport')
        if previous is not None and previous['round'] > observed_round:
            return
        # Fortresses replenish their militia for every invasion. We cannot tell
        # which defender casualties were militia, so retain a conservative bound.
        estimate = militia + max(0, defending_marines - max(0, defender_losses - militia))
        memory['groundBattleReport'] = {
            'round': observed_round, 'source': 'ground battle',
            'defending_marines': defending_marines, 'militia': militia,
            'defender_losses': defender_losses, 'estimated_defenders': estimate,
        }

    def calcFleetStrength(self, chosenSystem, calcMyStrength=True):
        if not calcMyStrength and chosenSystem.myEmpireID != self.myEmpireID:
            # Use the same radar report available to a player, not the galaxy's hidden units or orders.
            observation = self.knownIntel(chosenSystem, 'shipReport')
            report = observation['data'] if observation else {}
            hulls = {hull.name: hull.mass for hull in self.myGalaxy.shiphulldata.values()}
            strength = 0
            for line in report.values():
                count, separator, name = line.partition(' - ')
                if separator and count.isdigit():
                    strength += int(count) * hulls.get(name, 0)
            return strength
        strength = 0
        for shipID, myShip in self.myGalaxy.ships.items():
            location = myShip.toSystem if calcMyStrength else myShip.fromSystem
            if location == chosenSystem.id:
                if (calcMyStrength == True and myShip.empireID == self.myEmpireID) or (calcMyStrength == False and myShip.empireID != self.myEmpireID):
                    strength += myShip.myDesign.myShipHull.mass
        return strength
    
    def calcMarineStrength(self, chosenSystem, calcMyStrength=True):
        if not calcMyStrength:
            marine = self.knownIntel(chosenSystem, 'marineReport')
            industry = self.knownIntel(chosenSystem, 'industryReport')
            battle = self.__dict__.setdefault('lastKnownIntel', {}).get(chosenSystem.id, {}).get('groundBattleReport')
            radar_round = max((item['round'] for item in (marine, industry) if item), default=-1)
            if battle is not None and battle['round'] >= radar_round:
                return battle['estimated_defenders']
            strength = 0
            for line in (marine['data'] if marine else {}).values():
                count, separator, _ = line.partition(' - ')
                if separator and count.isdigit():
                    strength += int(count)
            fortresses = {data.name: data.output for data in self.myGalaxy.industrydata.values() if data.abr[1:] == 'MF'}
            for line in (industry['data'] if industry else {}).values():
                count, separator, name = line.partition(' - ')
                if separator and count.isdigit():
                    strength += int(count) * fortresses.get(name, 0)
            return strength
        strength = 0
        for regID, myReg in self.myGalaxy.regiments.items():
            if myReg.toSystem == chosenSystem.id and myReg.empireID == self.myEmpireID:
                strength += 1
        
        return strength

    def buildShips(self):
        designs = self.getValidDesignsToBuild()
        if not designs:
            return
        if self.round > 6:
            for systemID, mySystem in self.myGalaxy.systems.items():
                if mySystem.myEmpireID == self.myEmpireID and self.myEmpire.CR > 50000:
                    result = 1
                    while result == 1 and self.myEmpire.CR > 50000:
                        design_id = random.choice(designs)
                        dOrder = {'type': 'Add Ship', 'value': '1-%s' % design_id,
                                  'system': systemID, 'round': self.round}
                        result = self.myEmpire.genIndustryOrder(dOrder)
                        if result == 1:
                            self.setLog('BUILDSHIP: name:%s, round:%d' % (mySystem.name, self.round))
    
    def getValidDesignsToBuild(self):
        designs = []
        for designID, myShipDesign in self.myEmpire.shipDesigns.items():
            myShipDesign.setMyStatus()
            if myShipDesign.hasAllTech == 1 and myShipDesign.id in ['2','3','4','6','7','8','17','18','19']:
                designs.append(myShipDesign.id)
        return designs
                
    def buildMarines(self):
        """Use available installation capacity to build affordable researched troops."""
        if self.round <= 6:
            return
        existing = sum(reg.empireID == self.myEmpireID for reg in self.myGalaxy.regiments.values())
        pending = sum(int(order.value.split('-')[0]) for order in self.myEmpire.industryOrders.values()
                      if order.type == 'Add Regiment' and order.round == self.round)
        # Build enough to exceed the strongest known ground defense.
        desired = max([8] + [1 + self.calcMarineStrength(system, False)
                             for system in self.myGalaxy.systems.values()
                             if system.myEmpireID != self.myEmpireID])
        choices = [data for data in self.myGalaxy.regimentdata.values()
                   if data.id in ('2', '5', '8') and self.myEmpire.techTree[data.techReq].complete]
        for system in self.myGalaxy.systems.values():
            if system.myEmpireID != self.myEmpireID:
                continue
            while existing + pending < desired and self.myEmpire.CR > 30000 and system.availMIC - system.usedMIC >= 100:
                built = False
                for data in choices:
                    order = {'type': 'Add Regiment', 'value': '1-%s' % data.id,
                             'system': system.id, 'round': self.round}
                    if self.myEmpire.genIndustryOrder(order) == 1:
                        pending += 1
                        built = True
                        self.setLog('BUILDMARINE: name:%s, round:%d' % (system.name, self.round))
                        break
                if not built:
                    break

    def ensureMarineInstallation(self):
        """Queue an installation at a supplied system when none is present."""
        from anw.aw.order import IndustryOrder
        installation = self.myGalaxy.industrydata.get('34')
        if not installation or not self.myEmpire.techTree[installation.techReq].complete:
            return
        systems = [system for system in self.myGalaxy.systems.values() if system.myEmpireID == self.myEmpireID]
        for system in systems:
            system.resetCitiesUsed()
            for order in self.myEmpire.industryOrders.values():
                if order.system == system.id and order.type == 'Add Industry' and order.round == self.myGalaxy.currentRound and hasattr(order, 'reserved_cost'):
                    amount, industry_id = order.value.split('-')
                    system.citiesUsed += int(amount) * self.myGalaxy.industrydata[industry_id].cities
        if any(any(amount and self.myGalaxy.industrydata[industry_id].abr[1:] == 'MI'
                   for industry_id, amount in system.myIndustry.items()) for system in systems):
            return
        if any(order.type == 'Add Industry' and order.round == self.myGalaxy.currentRound
               and order.value.split('-')[-1] == installation.id for order in self.myEmpire.industryOrders.values()):
            return
        for system in sorted(systems, key=lambda item: item.cities - item.citiesUsed, reverse=True):
            if system.validateAddIndustry(self.myEmpireID, 1, installation.id) != 1:
                continue
            credits = installation.costCR * system.getCRToChargeToAddIndustry(1, installation.id)
            if system.payForAddIndustry(1, installation.id) == 1:
                order_id = self.myEmpire.getNextID(self.myEmpire.industryOrders)
                order = IndustryOrder({'id': order_id, 'type': 'Add Industry', 'system': system.id,
                                       'value': '1-%s' % installation.id, 'round': self.myGalaxy.currentRound})
                order.reserved_cost = [credits, installation.costAL, installation.costEC, installation.costIA]
                self.myEmpire.industryOrders[order_id] = order
                self.setLog('QUEUE %s on %s' % (installation.name, system.name))
                return

    def warpGateNeeded(self, system):
        """A planet with a gate, including a paid pending gate, needs no reserve."""
        if any(count and self.myGalaxy.industrydata[industry_id].abr[1:] == 'WG'
               for industry_id, count in system.myIndustry.items()):
            return False
        return not any(order.system == system.id and order.type == 'Add Industry'
                       and order.round == self.myGalaxy.currentRound
                       and self.myGalaxy.industrydata[order.value.split('-')[-1]].abr[1:] == 'WG'
                       for order in self.myEmpire.industryOrders.values())

    def ensureWarpGates(self):
        """Pay for one basic gate per planet using normal industry orders."""
        from anw.aw.order import IndustryOrder
        gate = self.myGalaxy.industrydata.get('37')
        if not gate or not self.myEmpire.techTree[gate.techReq].complete:
            return
        for system in self.myGalaxy.systems.values():
            if system.myEmpireID != self.myEmpireID or not self.warpGateNeeded(system):
                continue
            if system.validateAddIndustry(self.myEmpireID, 1, gate.id) != 1:
                continue
            credits = gate.costCR * system.getCRToChargeToAddIndustry(1, gate.id)
            if system.payForAddIndustry(1, gate.id) != 1:
                continue
            order_id = self.myEmpire.getNextID(self.myEmpire.industryOrders)
            order = IndustryOrder({'id': order_id, 'type': 'Add Industry', 'system': system.id,
                                   'value': '1-%s' % gate.id, 'round': self.myGalaxy.currentRound})
            order.reserved_cost = [credits, gate.costAL, gate.costEC, gate.costIA]
            self.myEmpire.industryOrders[order_id] = order
            self.setLog('QUEUE %s on %s' % (gate.name, system.name))

    def reset(self):
        """Reset AI assessments from last round"""
        for system in self.myGalaxy.systems.values():
            self.rememberRadarReport(system)
            self.rememberOccupiedOrbit(system)
        self.resetMySystems()
        self.setMyHomeworld()
        self.setHomeworldPaths()
        self.resetTopIndustry()
    
    def setMyHomeworld(self):
        """The AI Empire always needs a homeworld, set it if there is none"""
        if self.myHomeworldID == '' or self.myGalaxy.systems[self.myHomeworldID].myEmpireID != self.myEmpireID:
            max = 0
            for systemID, mySystem in self.myGalaxy.systems.items():
                if mySystem.myEmpireID == self.myEmpireID and mySystem.cities > max:
                    max = mySystem.cities
                    self.myHomeworldID = mySystem.id
        
    def resetMySystems(self):
        """Reset dict of my current systems under control, key = system id, value = dict"""
        self.mySystemOrders = {}
        for systemID, mySystem in self.myGalaxy.systems.items():
            if mySystem.myEmpireID == self.myEmpireID:
                if systemID in list(self.mySystemOrders.keys()):
                    self.mySystemOrders[systemID]['tobuild']=''
                    self.mySystemOrders[systemID]['threat']=0.0
                    self.mySystemOrders[systemID]['myValue']=1.0
                    self.mySystemOrders[systemID]['CRwanted']=0.0
                    self.mySystemOrders[systemID]['ALwanted']=0.0
                    self.mySystemOrders[systemID]['ECwanted']=0.0
                    self.mySystemOrders[systemID]['IAwanted']=0.0
                    self.mySystemOrders[systemID]['stepsToHomeworld']=999
                    self.mySystemOrders[systemID]['closestID']=systemID
                    self.mySystemOrders[systemID]['cluster']=0
                    self.mySystemOrders[systemID]['myDepot']=''
                else:
                    self.mySystemOrders[systemID] = {'threat':0.0,
                                                     'myValue':1.0,
                                                     'CRwanted':0.0,
                                                     'ALwanted':0.0,
                                                     'ECwanted':0.0,
                                                     'IAwanted':0.0,
                                                     'stepsToHomeworld':999,
                                                     'closestID':systemID,
                                                     'tobuild':'',
                                                     'cluster':0,
                                                     'myDepot':''}
    
    def setHomeworldPaths(self):
        """Each System needs to analyse how far it is from homeworld and which other system is the right
        direction for ships or resources to move towards the homeworld if that is needed"""
        from collections import deque

        queue = deque([(self.myHomeworldID, 0)])
        visited = {self.myHomeworldID}
        while queue:
            system_id, distance = queue.popleft()
            for neighbor in self.myGalaxy.systems[system_id].connectedSystems:
                if neighbor in self.mySystemOrders and neighbor not in visited:
                    visited.add(neighbor)
                    self.mySystemOrders[neighbor]['stepsToHomeworld'] = distance + 1
                    self.mySystemOrders[neighbor]['closestID'] = system_id
                    queue.append((neighbor, distance + 1))

    def setMyChildPaths(self, mySystemID, distance, closestID):
        mySystem = self.myGalaxy.systems[mySystemID]
        homeSystem = self.myGalaxy.systems[self.myHomeworldID]
        if mySystemID != self.myHomeworldID:
            self.mySystemOrders[mySystemID]['stepsToHomeworld'] = distance
            self.mySystemOrders[mySystemID]['closestID'] = closestID
            ##mySystem.name = 'ID:%s-CL:%s-D:%d' % (mySystemID,closestID,distance)##
        for id in self.myGalaxy.systems[mySystemID].connectedSystems:
            childSystem = self.myGalaxy.systems[id]
            if (childSystem.myEmpireID == self.myEmpireID and 
                closestID not in childSystem.connectedSystems and
                id != closestID and self.mySystemOrders[id]['stepsToHomeworld'] == 999):
                if funcs.getTargetRange(childSystem.x, childSystem.y, homeSystem.x, homeSystem.y) > funcs.getTargetRange(mySystem.x, mySystem.y, homeSystem.x, homeSystem.y):
                    self.setMyChildPaths(id, distance+1, mySystemID)
    
    def resetTopIndustry(self):
        """Reset the dict of topIndustry to see what is available to build based on current tech"""
        self.topIndustry = {}
        for dataID in funcs.sortStringList(list(self.myGalaxy.industrydata.keys())):
            myIndustryData = self.myGalaxy.industrydata[dataID]
            if self.myEmpire.techTree[myIndustryData.techReq].complete == 1: 
                id = myIndustryData.abr[1:]
                self.topIndustry[id] = myIndustryData
            
    def assessSituation(self):
        """Scan the system with all legal means and fill up information for later decisions"""
        # The home cluster includes every owned system reachable through owned
        # connections. Its assignments must not depend on available city space.
        for system_id, order in self.mySystemOrders.items():
            if system_id == self.myHomeworldID or order['stepsToHomeworld'] != 999:
                self.setToBuildCluster(order)
            else:
                order['threat'] = self.getThreatLevel(self.myGalaxy.systems[system_id])
                if order['threat'] > self.minthreat:
                    order['tobuild'] = 'defence'
        self.clusterScan()

    def setToBuildCluster(self, orderDict):
        """Set the orderDict to the latest cluster number"""
        orderDict['tobuild'] = 'cluster-%d' % self.clusterCount
        orderDict['cluster'] = self.clusterCount
        
    def clusterScan(self):
        """Continually scan systems into clusters and border planets"""
        while self.doAllSystemsHaveOrders() == 0:
            dClusterCenters = self.getClusterCenters()
            if dClusterCenters != {}:
                lSortedCenters = funcs.sortDictByValue(dClusterCenters, True)
                chosenCenter = lSortedCenters[0]
            else:
                return
            self.setupNewCluster(chosenCenter)
    
    def doAllSystemsHaveOrders(self):
        """Do all AI controlled systems have an assignment, ie cluster-x, defence, etc"""
        for systemID, orderDict in self.mySystemOrders.items():
            if orderDict['tobuild'] == '':
                return 0
        return 1
    
    def getClusterCenters(self):
        """return a list of systems that have at least 3 connections to systems that have no build order yet"""
        systems = []
        centers = {}
        for systemID, orderDict in self.mySystemOrders.items():
            if orderDict['tobuild'] == '':
                systems.append(systemID)
        for systemID in systems:
            mySystem = self.myGalaxy.systems[systemID]
            connections = self.getFreeConnections(mySystem)
            if connections > 2:
                centers[systemID] = connections
        return centers
    
    def getFreeConnections(self, mySystem):
        """Return number of free connections for system to systems that have no orders yet"""
        count = 0
        for otherSystemID in mySystem.connectedSystems:
            if otherSystemID in list(self.mySystemOrders.keys()):
                if self.mySystemOrders[otherSystemID]['tobuild'] == '':
                    count += 1
        return count
    
    def getClosestToHomeworld(self, newClusterCenters):
        """Go through list of new Cluster System hopefuls and choose the closest one to Homeworld"""
        closestID = ''
        closestRange = 99999.999
        myHomeworld = self.myGalaxy.systems[self.myHomeworldID]
        for systemID in newClusterCenters:
            mySystem = self.myGalaxy.systems[systemID]
            range = funcs.getTargetRange(mySystem.x, mySystem.y, myHomeworld.x, myHomeworld.y)
            if range < closestRange:
                closestRange = range
                closestID = systemID
        return systemID
    
    def setupNewCluster(self, centerID):
        """Setup a new cluster based on the cluster center that was chosen"""
        self.clusterCount += 1
        tobuild = 'cluster-%d' % self.clusterCount
        myCenterSystem = self.myGalaxy.systems[centerID]
        self.setToBuildCluster(self.mySystemOrders[centerID])
        for systemID in myCenterSystem.connectedSystems:
            if systemID in list(self.mySystemOrders.keys()):
                if self.mySystemOrders[systemID]['tobuild'] == '':
                    self.setToBuildCluster(self.mySystemOrders[systemID])
    
    def getThreatLevel(self, mySystem):
        """Scan the border planets and determine threat level 0 - 1.0"""
        threat = 0.0
        for systemID in mySystem.connectedSystems:
            borderSystem = self.myGalaxy.systems[systemID]
            otherEmpire = self.myGalaxy.empires[borderSystem.myEmpireID]
            if borderSystem.myEmpireID != mySystem.myEmpireID and otherEmpire.ai == 0 and borderSystem.myEmpireID != '0':
                borderFleetStrength = self.calcFleetStrength(borderSystem, calcMyStrength=False)
                borderArmyStrength = self.calcMarineStrength(borderSystem, calcMyStrength=False)
                myFleetStrength = self.calcFleetStrength(mySystem, calcMyStrength=True)
                myArmyStrength = self.calcMarineStrength(mySystem, calcMyStrength=True)
                if borderFleetStrength > myFleetStrength and borderArmyStrength > myArmyStrength:
                    threat += 5
                elif borderArmyStrength > myArmyStrength:
                    threat += 0.6
        return threat
            
    def updateRound(self):
        self.round = self.myGalaxy.currentRound
        
    def doMyTech(self):
        """An AI will research technology each round"""
        myTechs = self.getAvailTechToResearch()
        random.shuffle(myTechs)
        while self.myEmpire.rpAvail != 0:
            for myTech in myTechs:
                self.researchTech(myTech)
            if self.allTechResearched(myTechs) == 1:
                return
    
    def allTechResearched(self, myTechs):
        """If all current tech is set to max research then end tech researching"""
        for myTech in myTechs:
            id = '%s-%d' % (myTech.id, self.round)
            if id in list(self.myEmpire.techOrders.keys()):
                remain = myTech.requiredPoints - ast.literal_eval(self.myEmpire.techOrders[id].value) - myTech.currentPoints
            else:
                remain = myTech.requiredPoints
            if remain > 0:
                return 0
        return 1
                
    def getAvailTechToResearch(self):
        """Return a list of technology that is available to research this round"""
        myTechs = []
        for id, myTech in self.myEmpire.techTree.items():
            if myTech.complete == 0:
                avail = 1
                for preTechID in myTech.preTechs:
                    preTech = self.myEmpire.techTree[preTechID]
                    if preTech.complete == 0:
                        avail = 0
                if avail == 1:
                    myTechs.append(myTech)
        return myTechs
        
    def researchTech(self, myTech):
        """Actually try to research the technology chosen by the default amount specified by this AI type"""
        amount = self.getResearchAmount(myTech)
        if amount > 0:
            self.setLog('TECH: type:%s, value:%d, round:%d' % (myTech.id, amount, self.round))
            self.myEmpire.genTechOrder({'type':myTech.id, 'value':amount, 'round':self.round})
    
    def getResearchAmount(self, myTech):
        """How much can the AI actually research at this moment"""
        tech = 0
        if self.myEmpire.rpAvail < self.tech:
            tech = self.myEmpire.rpAvail
        else:
            tech = self.tech
        if myTech.requiredPoints - myTech.currentPoints < tech:
            return myTech.requiredPoints - myTech.currentPoints
        return tech

    def isDesignValidToResearch(self, myDesign):
        """This check is for carrier designs which depend on drone designs being researched first"""
        for key, value in myDesign[3].items():
            if 'dronedesign' in list(value.keys()):
                if value['dronedesign'] not in list(self.myEmpire.droneDesigns.keys()):
                    return 0
        return 1
                
    def doMyDroneDesign(self):
        """Research a Drone Design instead, because the ship design requires it most likely"""
        myDroneDesign = self.myDroneDesigns.pop()
        self.setLog('DRONEDESIGN: name:%s, round:%d' % (myDroneDesign[0], self.round))
        self.myEmpire.genDroneDesign(myDroneDesign[0],myDroneDesign[1],myDroneDesign[2],myDroneDesign[3])

    def getClusterBuildOrders(self):
        """Multiple Planet Clusters identified have to be given orders as to what each planet should build
        to support the cluster"""
        clusters = {}
        for i in range(1,100):
            clusters[i] = []
        for systemID, orderDict in self.mySystemOrders.items():
            if 'cluster' in orderDict['tobuild']:
                (clusterName, clusterID) = orderDict['tobuild'].split('-')
                clusters[int(clusterID)].append(systemID)
        for clusterID, systemIDList in clusters.items():
            if systemIDList != []:
                self.setMyClusterBuildOrder(systemIDList)
            
    def setMyClusterBuildOrder(self, systemIDList):
        """This List of Systems is in a cluster, figure out what
        each planet should be building within that cluster"""
        (lConnect, lCities) = self.sortCluster(systemIDList)
        if self.myHomeworldID in lConnect:
            depotID = self.myHomeworldID
        else:
            depotID = lConnect[0]
        self.mySystemOrders[depotID]['tobuild'] = 'depot'
        lCities.remove(depotID)
        assignOrder = ['energy','array','alloy','energy','array','misc','alloy','misc']
        count = 0
        for systemID in lCities:
            self.mySystemOrders[systemID]['tobuild'] = assignOrder[count % len(assignOrder)]
            self.mySystemOrders[systemID]['myDepot'] = depotID
            count += 1
                
    def sortCluster(self, systemIDList):
        """take list of systems and return a dict = {planetid:num connections, ...} 
        and list [planet ID with most connections, ....]"""
        dConnect = {}
        lConnect = []
        dCities = {}
        lCities = {}
        for systemID in systemIDList:
            count1 = 0
            mySystem = self.myGalaxy.systems[systemID]
            for connectID in mySystem.connectedSystems:
                if connectID in systemIDList:
                    count1 += 1
            dConnect[systemID] = count1
            dCities[systemID] = mySystem.cities
        lConnect = funcs.sortDictByValue(dConnect, True)
        lCities = funcs.sortDictByValue(dCities, True)
        return (lConnect,lCities)

    def doMySystemBuilds(self):
        """Every system needs to go through its system build orders based on earlier assessments"""
        for systemID, orderDict in self.mySystemOrders.items():
            if orderDict['tobuild'] != '' and orderDict['tobuild'] in list(ai_builds_techreq.keys()):
                mySystem = self.myGalaxy.systems[systemID]
                role = orderDict['tobuild']
                focus = 1 if role == 'energy' else 2 if role == 'array' else 0
                needs_change = (mySystem.cityIndustry[focus] != mySystem.cities or
                                (self.warpGateNeeded(mySystem) and mySystem.citiesUsed >= mySystem.cities))
                if not needs_change and mySystem.citiesUsed >= mySystem.cities and self.myGalaxy.currentRound % 5 != 0:
                    continue
                self.removeAllIndustry(mySystem)
                ##mySystem.name = '%s-%d' % (orderDict['tobuild'], orderDict['cluster'])## DEBUG
                self.buildNewIndustry(mySystem, orderDict['tobuild'])
                self.setupGenTradeRoute(mySystem)
                
    def setupGenTradeRoute(self, mySystem):
        """Any System that was setup needs to assess if it should send its resources to its cluster depot center"""
        if self.mySystemOrders[mySystem.id]['tobuild'] == 'depot' or self.warpGateNeeded(mySystem):
            return
        else:
            for systemID, orderDict in self.mySystemOrders.items():
                if (orderDict['cluster'] == self.mySystemOrders[mySystem.id]['cluster'] and
                    orderDict['tobuild'] == 'depot'):
                    self.addGenTradeRoute(mySystem.id, systemID)
                    return
    
    def updateCityFocus(self):
        """City focus should change if system builds have changed"""
        for systemID, orderDict in self.mySystemOrders.items():
            if orderDict['tobuild'] in ai_builds_techreq:
                mySystem = self.myGalaxy.systems[systemID]
                if 'energy' in orderDict['tobuild']:
                    self.changeCityIndustry(systemID, [0, mySystem.cities, 0])
                elif 'array' in orderDict['tobuild']:
                    self.changeCityIndustry(systemID, [0, 0, mySystem.cities])
                else:
                    self.changeCityIndustry(systemID, [mySystem.cities, 0, 0])
    
    def removeAllIndustry(self, mySystem):
        """System will remove all industry in preparation for changing system industry focus"""
        result1 = 'error'
        result2 = 'error'
        result3 = 'error'
        for dataID, number in mySystem.myIndustry.items():
            myOldIndustryData = self.myGalaxy.industrydata[dataID]
            if number > 0 and myOldIndustryData.abr[1:] != 'WG':
                result1 = mySystem.validateRemoveIndustry(self.myEmpireID, number, myOldIndustryData.id)
                if result1 == 1:
                    result2 = mySystem.removeIndustry(number, myOldIndustryData.id)
                    if result2 == 1:
                        result3 = mySystem.refundForRemoveIndustry(number, myOldIndustryData.id)
                self.setLog('REMOVE %s from %s <%s,%s,%s>' % (myOldIndustryData.name, mySystem.name, result1, result2, result3))
                
    def changeCityIndustry(self, systemID, newIndustryList):
        """change city industry focus list=[AL,EC,IA]"""
        result1 = 'error'
        result2 = 'error'
        mySystem = self.myGalaxy.systems[systemID]
        result1 = mySystem.validateUpdateCityIndustry(self.myEmpireID, newIndustryList)
        if result1 == 1:
            result2 = mySystem.updateCityIndustry(newIndustryList)
        self.setLog('UPDATE %s CITY FOCUS to %s <%s,%s>' % (mySystem.name, newIndustryList, result1, result2))
                
    def buildNewIndustry(self, mySystem, order):
        """System has been given orders to build or upgrade industry of order = depot for example which breaks down to a list of facilities"""
        result1 = 'error'
        result2 = 'error'
        result3 = 'error'
        order = self.getOrderBasedOnTech(order)
        buildList = ai_builds[order][mySystem.cities]
        for buildOrder in buildList:
            (num, type) = buildOrder.split('-')
            num = int(num)
            try:
                myIndustryData = self.topIndustry[type]
            except:
                return
            space = mySystem.cities - mySystem.citiesUsed
            if self.warpGateNeeded(mySystem) and type != 'WG':
                space -= 1
            if space <= 0:
                return
            for i in range(0,min(num, space // myIndustryData.cities)):
                if mySystem.checkResources(myIndustryData.costCR,myIndustryData.costAL,myIndustryData.costEC,myIndustryData.costIA) == 1:
                    result1 = mySystem.validateAddIndustry(self.myEmpireID, 1, myIndustryData.id)
                    if result1 == 1:
                        result2 = mySystem.payForAddIndustry(1, myIndustryData.id)
                        if result2 == 1:
                            result3 = mySystem.addIndustry(1, myIndustryData.id)
                    self.setLog('ADD %s to %s <%s,%s,%s>' % (myIndustryData.name, mySystem.name, result1, result2, result3))
                else:
                    self.mySystemOrders[mySystem.id]['CRwanted'] += myIndustryData.costCR
                    self.mySystemOrders[mySystem.id]['ALwanted'] += myIndustryData.costAL
                    self.mySystemOrders[mySystem.id]['ECwanted'] += myIndustryData.costEC
                    self.mySystemOrders[mySystem.id]['IAwanted'] += myIndustryData.costIA
    
    def getOrderBasedOnTech(self, order):
        """Cycle through current researched technology to decide which order dict to use"""
        count = 0
        for techList in ai_builds_techreq[order]:
            valid = 1
            for techID in techList:
                myTech = self.myEmpire.techTree[techID]
                if myTech.complete == 0:
                    valid = 0
            if valid == 0:
                return '%s%d' % (order, count-1)
            count += 1
        return '%s%d' % (order, count-1)
    
    def addGenTradeRoute(self, fromSystemID, toSystemID):
        """Setup a GEN trade route from one system to another"""
        result1 = 'error'
        id = '%s-%s-GEN' % (fromSystemID, toSystemID)
        if id in list(self.myGalaxy.tradeRoutes.keys()):
            return
        tradeRouteDict = {'AL':0,'EC':0,'IA':0,'fromSystem':fromSystemID,
                          'toSystem':toSystemID, 'id':id,
                          'oneTime':0, 'type':'GEN'}
        result1 = self.myGalaxy.genTradeRoute(tradeRouteDict)
        self.setLog('ADD GEN TRADE ROUTE %s-%s <%s>' % (fromSystemID, toSystemID, result1))
    
    def depotOrders(self):
        """Fund gates locally and move remaining resources along owned connections."""
        gate = self.myGalaxy.industrydata.get('37')
        reserve = (gate.costAL, gate.costEC, gate.costIA) if gate and self.myEmpire.techTree[gate.techReq].complete else (0, 0, 0)
        systems = {sid: self.myGalaxy.systems[sid] for sid in self.mySystemOrders}
        # A production route would bypass the local gate reserve.
        for route in list(self.myGalaxy.tradeRoutes.values()):
            if route.type == 'GEN' and route.fromSystem in systems and self.warpGateNeeded(systems[route.fromSystem]):
                self.myGalaxy.cancelTradeRoute(route.id, self.myGalaxy.currentRound, 0)

        def local_need(system):
            if not self.warpGateNeeded(system):
                return [0, 0, 0]
            return [max(0, cost - amount) for cost, amount in zip(reserve, (system.AL, system.EC, system.IA))]

        # Fund deficits in each child subtree one hop at a time, then forward
        # remaining resources home. All transfers use ordinary one-time orders.
        from collections import deque
        parents = {self.myHomeworldID: self.myHomeworldID}
        queue = deque([self.myHomeworldID])
        while queue:
            sid = queue.popleft()
            source = systems[sid]
            neighbors = list(source.connectedSystems)
            if source.availWGC > source.usedWGC:
                neighbors += [neighbor for neighbor in source.warpGateSystems
                              if neighbor in systems and systems[neighbor].availWGC > systems[neighbor].usedWGC]
            for neighbor in neighbors:
                if neighbor in systems and neighbor not in parents:
                    parents[neighbor] = sid
                    queue.append(neighbor)
        children = {sid: [] for sid in systems}
        for sid, parent in parents.items():
            if parent != sid:
                children[parent].append(sid)
        needs = {}
        def subtree_need(sid):
            needed = local_need(systems[sid])
            for child in children[sid]:
                child_need = subtree_need(child)
                needed = [a + b for a, b in zip(needed, child_need)]
            needs[sid] = needed
            return needed
        for sid in systems:
            if sid not in parents or parents[sid] == sid:
                subtree_need(sid)
        for sid, system in systems.items():
            keep = reserve if self.warpGateNeeded(system) else (0, 0, 0)
            available = [max(0, amount - minimum) for amount, minimum in zip((system.AL, system.EC, system.IA), keep)]
            for child in children[sid]:
                send = [min(amount, wanted) for amount, wanted in zip(available, needs[child])]
                self.addREGTradeRoute(sid, child, *send)
                available = [max(0, amount - sent) for amount, sent in zip((system.AL, system.EC, system.IA), keep)]
            parent = parents.get(sid, sid)
            if parent in systems and parent != sid:
                if not self.addREGTradeRoute(sid, parent, *available):
                    fallback = self.mySystemOrders[sid]['closestID']
                    if fallback in systems and fallback not in (sid, parent):
                        self.addREGTradeRoute(sid, fallback, *available)

    def depotGiveResForIndustry(self, depotID):
        """Depot System should distribute its resources to its systems in need for industry building"""
        for systemID, orderDict in self.mySystemOrders.items():
            if orderDict['myDepot'] == depotID:
                self.addREGTradeRoute(depotID, systemID, orderDict['ALwanted'],
                                      orderDict['ECwanted'],orderDict['IAwanted'])

    def addREGTradeRoute(self, fromSystemID, toSystemID, AL, EC, IA):
        """Setup a REG trade route from one system to another"""
        if (AL == 0 and EC == 0 and IA == 0):
            return False
        result1 = 'error'
        id = '%s-%s-REG' % (fromSystemID, toSystemID)
        if id in list(self.myGalaxy.tradeRoutes.keys()):
            return False
        tradeRouteDict = {'AL':AL,'EC':EC,'IA':IA,'fromSystem':fromSystemID,
                          'toSystem':toSystemID, 'id':id,
                          'oneTime':1, 'type':'REG'}
        source, destination = self.myGalaxy.systems[fromSystemID], self.myGalaxy.systems[toSystemID]
        if toSystemID not in source.connectedSystems:
            from anw.aw.traderoute import TradeRoute
            required = TradeRoute(tradeRouteDict).getWarpRequired(self.myGalaxy)
            if required > min(source.availWGC - source.usedWGC, destination.availWGC - destination.usedWGC):
                return False
        result1 = self.myGalaxy.genTradeRoute(tradeRouteDict)
        self.setLog('ADD REG TRADE ROUTE %s-%s AL=%d EC=%d IA=%d <%s>' % (fromSystemID, toSystemID, AL, EC, IA, result1))
        return result1 == 1
